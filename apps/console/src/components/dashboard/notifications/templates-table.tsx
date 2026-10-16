import type { NotificationTemplateRow, TemplateLocale } from "@academorix/api";
import { useAdminTemplates } from "@academorix/api/react";
import type { NotificationCategory, NotificationChannel } from "@academorix/domain";
import { CATEGORY_INFO, CHANNEL_INFO } from "@academorix/domain";
import { Envelope, Lock } from "@gravity-ui/icons";
import { Chip } from "@heroui/react";
import { useMemo } from "react";

import { useT } from "@/lib/i18n";
import { ErrorState } from "@/components/platform/error-state";
import { EmptyState } from "@/components/platform/empty-state";
import { ResourceTable, useResource, type ResourceColumn, type ResourceFilter } from "../crud";
import { useNotificationLabels } from "./labels";

/**
 * Settings → Notifications → Templates list.
 * ResourceTable with search, filters (category, channel, mandatory), sort by sent30d, and
 * table memory. A row click opens the edit drawer.
 */
export function TemplatesTable({
  onOpen,
}: {
  onOpen: (key: string, template: NotificationTemplateRow) => void;
}) {
  const t = useT();
  const labels = useNotificationLabels();
  const q = useAdminTemplates();
  const resource = useResource({
    noun: t("console.ops.notifications.template.noun"),
    plural: t("console.ops.notifications.template.plural"),
    module: "M10",
    list: { ...q, data: q.data?.items },
  });

  const columns: readonly ResourceColumn<NotificationTemplateRow>[] = useMemo(
    () => [
      {
        id: "name",
        header: t("console.ops.notifications.template.name"),
        isPrimary: true,
        sortable: true,
        value: (r) => r.name,
        cell: (r) => (
          <span className="flex items-center gap-1.5 font-semibold">
            {r.name}
            {r.mandatory ? (
              <Lock
                aria-label={t("console.ops.notifications.settings.alwaysSent")}
                className="size-3.5 text-muted"
              />
            ) : null}
          </span>
        ),
      },
      {
        id: "category",
        header: t("console.ops.notifications.log.category"),
        card: "subtitle",
        value: (r) => labels.category(r.category),
      },
      {
        id: "channels",
        header: t("console.ops.notifications.template.channels"),
        card: "field",
        value: (r) => r.channels.map(labels.channel).join(", "),
        cell: (r) => (
          <div className="flex flex-wrap gap-1">
            {r.channels.map((ch) => (
              <Chip key={ch} size="sm" variant="soft">
                {labels.channel(ch)}
              </Chip>
            ))}
          </div>
        ),
      },
      {
        id: "mandatory",
        header: t("console.ops.notifications.template.mandatory"),
        card: "field",
        value: (r) =>
          r.mandatory
            ? t("console.ops.notifications.template.mandatory")
            : t("console.ops.notifications.template.optional"),
        cell: (r) =>
          r.mandatory ? (
            <Lock
              aria-label={t("console.ops.notifications.settings.alwaysSent")}
              className="size-4 text-muted"
            />
          ) : null,
      },
      {
        id: "emailTemplate",
        header: t("console.ops.notifications.template.emailTemplate"),
        card: "field",
        value: (r) => r.emailTemplate ?? "—",
        cell: (r) =>
          r.emailTemplate ? (
            <Chip size="sm" variant="soft">
              <Envelope aria-hidden className="size-3" />
              <Chip.Label>{r.emailTemplate}</Chip.Label>
            </Chip>
          ) : null,
      },
      {
        id: "sent30d",
        header: t("console.ops.notifications.template.sent30d"),
        align: "end",
        sortable: true,
        card: "field",
        value: (r) => r.sent30d,
        cell: (r) => <span className="type-data tabular-nums text-sm">{r.sent30d}</span>,
      },
      {
        id: "overrides",
        header: t("console.ops.notifications.template.overrides"),
        card: "field",
        value: (r) =>
          r.overrides
            .filter((o) => o.publishedVersion !== null)
            .map((o) => o.locale)
            .join(", "),
        cell: (r) => (
          <div className="flex flex-wrap gap-1">
            {r.overrides.map((o) => (
              <Chip
                key={o.locale}
                size="sm"
                variant="soft"
                color={o.publishedVersion !== null ? "success" : "default"}
              >
                {localeLabel(o.locale)}
                {o.publishedVersion !== null && o.publishedVersion > 0
                  ? ` v${o.publishedVersion}`
                  : ""}
              </Chip>
            ))}
          </div>
        ),
      },
    ],
    [t, labels],
  );

  const filters: readonly ResourceFilter<NotificationTemplateRow>[] = useMemo(
    () => [
      {
        id: "category",
        label: t("console.ops.notifications.log.category"),
        allLabel: "All",
        options: Object.entries(CATEGORY_INFO).map(([key, info]) => ({
          id: key,
          label: t.dynamic(`notifications.category.${key}`, info.label),
        })),
        match: (r, v) => v === ALL || r.category === v,
      },
      {
        id: "channel",
        label: t("console.ops.notifications.template.channels"),
        allLabel: "All",
        options: Object.entries(CHANNEL_INFO).map(([key, info]) => ({
          id: key,
          label: t.dynamic(`console.ops.notifications.channel.${key}`, info.label),
        })),
        match: (r, v) => v === ALL || r.channels.includes(v as NotificationChannel),
      },
      {
        id: "mandatory",
        label: t("console.ops.notifications.template.mandatory"),
        allLabel: "All",
        options: [
          { id: "true", label: t("console.ops.notifications.template.mandatory") },
          { id: "false", label: t("console.ops.notifications.template.optional") },
        ],
        match: (r, v) =>
          v === ALL || (v === "true" && r.mandatory) || (v === "false" && !r.mandatory),
      },
    ],
    [t],
  );

  const search = (r: NotificationTemplateRow) =>
    `${r.name} ${r.description} ${r.key}`.toLowerCase();

  if (q.isError && !q.data) {
    return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  }

  return (
    <ResourceTable
      ariaLabel={t("console.ops.notifications.template.pageTitle")}
      columns={columns}
      csvFilename="notification-templates"
      empty={{
        title: t("console.ops.notifications.template.empty"),
        description: t("console.ops.notifications.template.emptyHint"),
        pictogram: "report",
      }}
      filters={filters}
      getRowId={(r) => r.key}
      initialSort={{ column: "name", direction: "ascending" }}
      resource={resource}
      search={search}
      searchPlaceholder={t("console.ops.notifications.template.searchPlaceholder")}
      selectable={false}
      tableId="notification-templates"
      onView={(r) => onOpen(r.key, r)}
    />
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

const ALL = "__all__";
