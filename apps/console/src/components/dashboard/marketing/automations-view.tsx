import type { AutomationView } from "@academorix/api";
import { useMarketingAutomations, useSetAutomationStatus } from "@academorix/api/react";
import type { AutomationStatus } from "@academorix/domain";
import { CircleCheck, CirclePause, CircleXmark, Pencil, Plus } from "@gravity-ui/icons";
import { Button, Card } from "@heroui/react";
import { useMemo } from "react";
import { useNavigate } from "react-router";

import { StatusChip } from "@/components/platform/status";
import { useT } from "@/components/i18n/i18n";

import { PageHeader } from "../ui";
import {
  useChannelList,
  useFormatDateTime,
  useFormatNumber,
  useMayManageMarketing,
} from "./shared";
import {
  bulkConfirm,
  ResourceTable,
  runBulk,
  useResource,
  type BulkAction,
  type ResourceColumn,
} from "../crud";

/*
 * /marketing/automations — set it once: when someone joins a saved audience, wait, then send a
 * message (TASKLIST S.2). A row opens the editor drawer (/marketing/automations/:automationId);
 * the dispatcher enrols joiners and sends through the campaign pipeline (consent, quiet hours,
 * frequency cap). Counts and permissions are the server's.
 */

const STATUS_TONE: Record<
  AutomationStatus,
  ["success" | "warning" | "danger" | "default", typeof Pencil]
> = {
  draft: ["default", Pencil],
  active: ["success", CircleCheck],
  paused: ["warning", CirclePause],
  archived: ["danger", CircleXmark],
};

export function AutomationStatusChip({ status }: { status: AutomationStatus }) {
  const t = useT();
  const [tone, icon] = STATUS_TONE[status];
  return <StatusChip tone={tone} icon={icon} label={t(`marketing.automation.status.${status}`)} />;
}

export function AutomationsView() {
  const t = useT();
  const q = useMarketingAutomations();
  const navigate = useNavigate();
  const mayManage = useMayManageMarketing();
  const channels = useChannelList();
  const when = useFormatDateTime();
  const n = useFormatNumber();

  const list = {
    data: q.data?.items,
    isPending: q.isPending,
    isError: q.isError,
    error: q.error,
    isFetching: q.isFetching,
    refetch: q.refetch,
  };

  const automations = useResource<AutomationView>({
    noun: "automation",
    plural: "automations",
    module: "M10",
    list,
  });

  // Switch on, pause or archive many at once; each automation's `can.*` (the server's) decides.
  const setStatus = useSetAutomationStatus();
  const move = (
    status: Exclude<AutomationStatus, "draft">,
    label: string,
    applies: (a: AutomationView) => boolean,
    tone?: "danger",
  ): BulkAction<AutomationView> => ({
    id: status,
    label,
    ...(tone ? { tone } : {}),
    confirm: (picked) => bulkConfirm(t, label, picked.filter(applies).length, tone ?? "default"),
    onAction: (picked) =>
      runBulk(t, picked, (a) => setStatus.mutateAsync({ automationId: a.id, status }), {
        applies,
      }),
  });
  const bulkActions: readonly BulkAction<AutomationView>[] = mayManage
    ? [
        move("active", t("marketing.automation.switchOn"), (a) => a.can.activate),
        move("paused", t("marketing.automation.pause"), (a) => a.can.pause),
        move("archived", t("marketing.automation.archive"), (a) => a.can.archive, "danger"),
      ]
    : [];

  const columns = useMemo<readonly ResourceColumn<AutomationView>[]>(
    () => automationColumns(t, channels, when, n),
    [t, channels, when, n],
  );

  return (
    <div className="space-y-6">
      <PageHeader
        actions={
          mayManage ? (
            <Button onPress={() => void navigate("/marketing/automations/new")}>
              <Plus aria-hidden className="size-4" />
              {t("marketing.automation.new")}
            </Button>
          ) : null
        }
        description={t("marketing.automation.pageDescription")}
        title={t("marketing.automation.pageTitle")}
      />
      <Card className="p-0">
        <ResourceTable
          resource={automations}
          bulkActions={bulkActions}
          getRowId={(a) => a.id}
          ariaLabel={t("marketing.automation.pageTitle")}
          csvFilename="automations"
          search={false}
          onView={(a) => void navigate(`/marketing/automations/${a.id}`)}
          initialSort={{ column: "updated", direction: "descending" }}
          empty={{
            title: t("marketing.automation.empty"),
            description: t("marketing.automation.emptyHint"),
          }}
          columns={columns}
        />
      </Card>
    </div>
  );
}

/** The automations table columns. Module-level: its cells are not components defined during render. */
function automationColumns(
  t: ReturnType<typeof useT>,
  channels: ReturnType<typeof useChannelList>,
  when: ReturnType<typeof useFormatDateTime>,
  n: ReturnType<typeof useFormatNumber>,
): readonly ResourceColumn<AutomationView>[] {
  return [
    {
      id: "name",
      header: t("marketing.automation.name"),
      isPrimary: true,
      sortable: true,
      value: (a) => a.name,
      cell: (a) => (
        <span className="flex flex-col gap-0.5">
          <span className="font-medium">{a.name}</span>
          <span className="type-small text-muted">{channels(a.channels)}</span>
        </span>
      ),
    },
    {
      id: "status",
      header: t("marketing.automation.statusLabel"),
      sortable: true,
      card: "status",
      value: (a) => a.status,
      cell: (a) => <AutomationStatusChip status={a.status} />,
    },
    {
      id: "audience",
      header: t("marketing.automation.trigger"),
      value: (a) => a.audienceName,
      cell: (a) => a.audienceName || t("marketing.automation.audienceGone"),
    },
    {
      id: "wait",
      header: t("marketing.automation.waitColumn"),
      value: (a) => a.delayDays,
      cell: (a) => t("marketing.automation.waitDays", { count: a.delayDays }),
    },
    {
      id: "waiting",
      header: t("marketing.automation.waiting"),
      align: "end",
      sortable: true,
      value: (a) => a.waiting,
      cell: (a) => <span className="type-data tabular-nums">{n(a.waiting)}</span>,
    },
    {
      id: "delivered",
      header: t("marketing.automation.delivered"),
      align: "end",
      sortable: true,
      value: (a) => a.results.delivered,
      cell: (a) => <span className="type-data tabular-nums">{n(a.results.delivered)}</span>,
    },
    {
      id: "updated",
      header: t("marketing.common.updated"),
      align: "end",
      sortable: true,
      value: (a) => a.updatedAt,
      cell: (a) => (
        <span className="flex flex-col gap-0.5 text-end">
          <time dateTime={a.updatedAt} className="text-muted">
            {when(a.updatedAt)}
          </time>
          <span className="type-small text-muted">{a.updatedByName}</span>
        </span>
      ),
    },
  ];
}
