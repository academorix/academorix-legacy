import type { NotificationTemplate } from "@academorix/api";
import { useAdminNotificationSettings } from "@academorix/api/react";
import { NOTIFICATION_CATEGORIES, NOTIFICATION_CHANNELS } from "@academorix/domain";
import { CircleCheck, Envelope, Lock, Pencil, TextAlignLeft } from "@gravity-ui/icons";
import { Chip } from "@heroui/react";
import { useMemo, useState } from "react";
import { Link } from "react-router";

import { StatusChip, type StatusTone } from "@/components/platform/status";
import { useT } from "@/components/i18n/i18n";

import { ResourcePageHeader, ResourceTable, useResource, type ResourceColumn } from "../crud";
import { ALL } from "../filters";
import { useCategoryOffered, useNotificationLabels } from "./labels";
import { templateAudience } from "./r183-model";
import { TemplateCopySheet } from "./template-copy-sheet";

/*
 * /communication/notifications/templates — the notification system matrix (spec 051 §52): every
 * operational notification with its category, channels (email / SMS / push / in-app), React
 * Email template and 30-day volume. Searchable, filterable and paged instead of one long list;
 * which channels are on by default stays in Settings → Notifications. A row opens the academy's
 * own wording for it (backlog 2.47).
 */
/** The academy's own wording per template (spec 051 §52, ACA-379): live, a draft, or the standard text. */
const COPY_CHIP: Record<
  NotificationTemplate["copy"],
  { tone: StatusTone; icon: typeof CircleCheck; label: string }
> = {
  published: {
    tone: "success",
    icon: CircleCheck,
    label: "console.ops.notifications.templates.copy.published",
  },
  draft: { tone: "warning", icon: Pencil, label: "console.ops.notifications.templates.copy.draft" },
  standard: {
    tone: "default",
    icon: TextAlignLeft,
    label: "console.ops.notifications.templates.copy.standard",
  },
};
const COPY_STATES = ["published", "draft", "standard"] as const;

export function NotificationTemplatesView() {
  const t = useT();
  const labels = useNotificationLabels();
  const offered = useCategoryOffered();
  const q = useAdminNotificationSettings();
  const [channel, setChannel] = useState<string>(ALL);
  const [category, setCategory] = useState<string>(ALL);
  const [kind, setKind] = useState<string>(ALL);
  const [copy, setCopy] = useState<string>(ALL);
  const [editing, setEditing] = useState<NotificationTemplate | null>(null);

  const resource = useResource<NotificationTemplate>({
    noun: "template",
    plural: "templates",
    module: "M10",
    // A module's own templates (the community's) are not listed while that module is off.
    list: { ...q, data: q.data?.templates.filter((tpl) => offered(tpl.category)) },
  });

  const columns = useMemo<ResourceColumn<NotificationTemplate>[]>(
    () => [
      {
        id: "name",
        header: t("console.ops.notifications.templates.name"),
        isPrimary: true,
        minWidth: 240,
        sortable: true,
        value: (r) => r.name,
        cell: (r) => (
          <span className="min-w-0">
            <span className="flex items-center gap-1.5 font-medium">
              {r.name}
              {r.mandatory ? (
                <Lock
                  aria-label={t("console.ops.notifications.settings.alwaysSent")}
                  className="size-3.5 text-muted"
                />
              ) : null}
            </span>
            <span className="type-small block text-muted">{r.description}</span>
          </span>
        ),
      },
      {
        id: "category",
        header: t("console.ops.notifications.log.category"),
        sortable: true,
        card: "subtitle",
        value: (r) => labels.category(r.category),
      },
      {
        id: "channels",
        header: t("console.ops.notifications.log.channel"),
        card: "field",
        value: (r) => r.channels.map(labels.channel).join(", "),
      },
      {
        id: "audience",
        header: t("console.notify.r183.tpl.audience"),
        card: "field",
        value: (r) =>
          t.dynamic(
            `console.notify.r183.tpl.audience.${templateAudience(r.category)}`,
            templateAudience(r.category),
          ),
      },
      {
        id: "email",
        header: t("console.ops.notifications.templates.emailTemplate"),
        value: (r) => r.emailTemplate ?? "",
        cell: (r) =>
          r.emailTemplate ? (
            <Chip size="sm" variant="soft">
              <Envelope aria-hidden className="size-3" />
              <Chip.Label>{r.emailTemplate}</Chip.Label>
            </Chip>
          ) : (
            "—"
          ),
        defaultHidden: true,
      },
      {
        id: "copy",
        header: t("console.ops.notifications.templates.copy"),
        sortable: true,
        card: "field",
        value: (r) => t.dynamic(COPY_CHIP[r.copy].label, r.copy),
        cell: (r) => (
          <StatusChip
            icon={COPY_CHIP[r.copy].icon}
            label={t.dynamic(COPY_CHIP[r.copy].label, r.copy)}
            tone={COPY_CHIP[r.copy].tone}
          />
        ),
      },
      {
        id: "sent30d",
        header: t("console.ops.notifications.settings.sent30d"),
        align: "end",
        sortable: true,
        card: "field",
        value: (r) => r.sent30d,
      },
    ],
    [t, labels],
  );

  return (
    <div className="space-y-6">
      <ResourcePageHeader
        count={q.data ? q.data.templates.filter((tpl) => offered(tpl.category)).length : null}
        description={
          <>
            {t("console.ops.notifications.templates.description")}{" "}
            <Link className="text-link" to="/settings/notifications">
              {t("nav.item.templates")}
            </Link>
          </>
        }
        module="M10"
        status="live"
        title={t("nav.item.notification-templates")}
      />
      <ResourceTable
        ariaLabel={t("nav.item.notification-templates")}
        columns={columns}
        csvFilename="notification-templates"
        empty={{
          title: t("console.ops.notifications.templates.emptyTitle"),
          description: t("console.ops.notifications.templates.emptyDescription"),
        }}
        filters={[
          {
            id: "channel",
            label: t("console.ops.notifications.log.channel"),
            allLabel: t("console.ops.notifications.log.anyChannel"),
            options: NOTIFICATION_CHANNELS.map((c) => ({ id: c, label: labels.channel(c) })),
            match: (r, v) => r.channels.some((c) => c === v),
            value: channel,
            onChange: setChannel,
          },
          {
            id: "category",
            label: t("console.ops.notifications.log.category"),
            allLabel: t("console.ops.notifications.log.anyCategory"),
            options: NOTIFICATION_CATEGORIES.filter(offered).map((c) => ({
              id: c,
              label: labels.category(c),
            })),
            match: (r, v) => r.category === v,
            value: category,
            onChange: setCategory,
          },
          {
            id: "kind",
            label: t("console.ops.notifications.templates.kind"),
            allLabel: t("console.ops.notifications.templates.anyKind"),
            options: [
              { id: "mandatory", label: t("console.ops.notifications.settings.alwaysSent") },
              { id: "optional", label: t("console.ops.notifications.templates.optional") },
            ],
            match: (r, v) => r.mandatory === (v === "mandatory"),
            value: kind,
            onChange: setKind,
          },
          {
            id: "copy",
            label: t("console.ops.notifications.templates.copy"),
            allLabel: t("console.ops.notifications.templates.copy.any"),
            options: COPY_STATES.map((c) => ({ id: c, label: t.dynamic(COPY_CHIP[c].label, c) })),
            match: (r, v) => r.copy === v,
            value: copy,
            onChange: setCopy,
          },
        ]}
        getRowId={(r) => r.key}
        // Single-row only (ACA-1221): a template's wording is edited one at a time.
        rowActions={[
          {
            id: "wording",
            label: t("console.ops.notifications.copy.edit"),
            onAction: setEditing,
          },
        ]}
        onView={setEditing}
        initialSort={{ column: "name", direction: "ascending" }}
        resource={resource}
        search={(r) => `${r.name} ${r.description} ${r.key} ${r.emailTemplate ?? ""}`}
        searchPlaceholder={t("console.ops.notifications.templates.search")}
      />
      <TemplateCopySheet template={editing} onClose={() => setEditing(null)} />
    </div>
  );
}
