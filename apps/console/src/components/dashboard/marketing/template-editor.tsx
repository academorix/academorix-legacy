import type { MarketingTemplateView } from "@academorix/api";
import {
  useCreateMarketingTemplate,
  useMarketingSettings,
  useMarketingTemplates,
  useUpdateMarketingTemplate,
} from "@academorix/api/react";
import {
  MARKETING_CHANNELS,
  validateContent,
  type MarketingChannel,
  type MarketingContent,
} from "@academorix/domain";
import { useTenant } from "@academorix/tenancy";
import { Input, Label, TextField } from "@heroui/react";
import { useState } from "react";
import { useParams } from "react-router";

import { useT } from "@/lib/i18n";
import { notify } from "@/components/platform/notify";

import { ResourceDrawer, RouteDrawer, useRouteOverlay } from "../drawer";
import { ErrorNote, RowsSkeleton } from "../ui";
import { ContentEditor } from "./content-editor";
import { CheckList, useChannelLabel, useErrorText } from "./shared";

/*
 * /marketing/templates/new and /marketing/templates/:templateId — a reusable message per
 * channel set, in English and Arabic (Russian planned), using allow-listed personalisation
 * fields only; the server refuses any other field (3.3, 3.4).
 */
export function TemplateEditorRoute() {
  const { templateId } = useParams();
  const t = useT();
  const q = useMarketingTemplates();
  const existing = templateId ? q.data?.items.find((x) => x.id === templateId) : null;
  return (
    <RouteDrawer ariaLabel={t("marketing.template.editorTitle")} size="xl">
      {q.isError ? (
        <ResourceDrawer hideCancel title={t("marketing.template.editorTitle")}>
          <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
        </ResourceDrawer>
      ) : !q.data || (templateId && !existing) ? (
        <ResourceDrawer hideCancel title={t("marketing.template.editorTitle")}>
          {q.isPending ? (
            <RowsSkeleton label={t("marketing.template.loading")} rows={4} />
          ) : (
            <p className="type-small text-muted">{t("marketing.template.notFound")}</p>
          )}
        </ResourceDrawer>
      ) : (
        <TemplateEditor existing={existing ?? null} fields={q.data.fields} />
      )}
    </RouteDrawer>
  );
}

function TemplateEditor({
  existing,
  fields,
}: {
  existing: MarketingTemplateView | null;
  fields: NonNullable<ReturnType<typeof useMarketingTemplates>["data"]>["fields"];
}) {
  const t = useT();
  const channel = useChannelLabel();
  const errorText = useErrorText();
  const overlay = useRouteOverlay();
  const settings = useMarketingSettings();
  const { tenant } = useTenant();
  const create = useCreateMarketingTemplate();
  const update = useUpdateMarketingTemplate();
  const [name, setName] = useState(existing?.name ?? "");
  const [channels, setChannels] = useState<MarketingChannel[]>([...(existing?.channels ?? [])]);
  const [content, setContent] = useState<MarketingContent>(
    existing?.content ?? { default: { en: { body: "" } } },
  );

  const valid = name.trim().length > 0 && validateContent(content).length === 0;
  const pending = create.isPending || update.isPending;
  const academy = settings.data?.emailFromName || tenant?.name || t("common.academy");

  const save = async () => {
    try {
      if (existing)
        await update.mutateAsync({
          templateId: existing.id,
          name: name.trim(),
          channels,
          content,
        });
      else await create.mutateAsync({ name: name.trim(), channels, content });
      notify.success(t("marketing.template.saved"));
      overlay.handleSuccess();
    } catch (e) {
      notify.danger(t("marketing.template.saveFailed"), { description: errorText(e) });
    }
  };

  const archive = async () => {
    if (!existing) return;
    try {
      await update.mutateAsync({ templateId: existing.id, archived: true });
      notify.success(t("marketing.template.archived"));
      overlay.handleSuccess();
    } catch (e) {
      notify.danger(t("marketing.template.saveFailed"), { description: errorText(e) });
    }
  };

  return (
    <ResourceDrawer
      cancelLabel={t("marketing.common.cancel")}
      primary={{
        label: t("marketing.template.save"),
        onPress: () => void save(),
        isPending: pending,
        isDisabled: !valid,
      }}
      secondary={
        existing
          ? [
              {
                label: t("marketing.template.archive"),
                variant: "danger-soft",
                onPress: () => void archive(),
                isDisabled: pending,
              },
            ]
          : undefined
      }
      subtitle={t("marketing.template.editorSubtitle")}
      title={existing ? existing.name : t("marketing.template.new")}
    >
      <div className="space-y-6">
        <div className="grid gap-4 md:grid-cols-2">
          <TextField isRequired value={name} onChange={setName}>
            <Label>{t("marketing.template.name")}</Label>
            <Input maxLength={80} />
          </TextField>
          <CheckList<MarketingChannel>
            description={t("marketing.template.channelsHint")}
            label={t("marketing.template.channels")}
            options={MARKETING_CHANNELS.map((c) => ({ id: c, label: channel(c) }))}
            value={channels}
            onChange={setChannels}
          />
        </div>
        <ContentEditor
          academyName={academy}
          channels={channels.length ? channels : MARKETING_CHANNELS}
          fields={fields}
          value={content}
          onChange={setContent}
        />
      </div>
    </ResourceDrawer>
  );
}
