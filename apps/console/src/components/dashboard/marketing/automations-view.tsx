import type { AutomationView } from "@academorix/api";
import { useMarketingAutomations } from "@academorix/api/react";
import type { AutomationStatus } from "@academorix/domain";
import { CircleCheck, CirclePause, CircleXmark, Pencil, Plus } from "@gravity-ui/icons";
import { Button, Card } from "@heroui/react";
import { Link, useNavigate } from "react-router";

import { useT } from "@/lib/i18n";

import { ToneChip, type ChipTone } from "../tone-chip";
import { EmptyNote, ErrorNote, PageHeader, RowsSkeleton } from "../ui";
import {
  useChannelList,
  useFormatDateTime,
  useFormatNumber,
  useMayManageMarketing,
} from "./shared";

/*
 * /marketing/automations — set it once: when someone joins a saved audience, wait, then send a
 * message (TASKLIST S.2). A row opens the editor drawer (/marketing/automations/:automationId);
 * the dispatcher enrols joiners and sends through the campaign pipeline (consent, quiet hours,
 * frequency cap). Counts and permissions are the server's.
 */

const STATUS_TONE: Record<AutomationStatus, [ChipTone, typeof Pencil]> = {
  draft: ["default", Pencil],
  active: ["success", CircleCheck],
  paused: ["warning", CirclePause],
  archived: ["danger", CircleXmark],
};

export function AutomationStatusChip({ status }: { status: AutomationStatus }) {
  const t = useT();
  const [tone, icon] = STATUS_TONE[status];
  return <ToneChip icon={icon} label={t(`marketing.automation.status.${status}`)} tone={tone} />;
}

export function AutomationsView() {
  const t = useT();
  const q = useMarketingAutomations();
  const navigate = useNavigate();
  const mayManage = useMayManageMarketing();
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
        {q.isError ? (
          <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
        ) : !q.data ? (
          <div className="p-4">
            <RowsSkeleton label={t("marketing.automation.loading")} rows={4} />
          </div>
        ) : q.data.items.length === 0 ? (
          <EmptyNote title={t("marketing.automation.empty")}>
            {t("marketing.automation.emptyHint")}
          </EmptyNote>
        ) : (
          <AutomationTable items={q.data.items} />
        )}
      </Card>
    </div>
  );
}

function AutomationTable({ items }: { items: readonly AutomationView[] }) {
  const t = useT();
  const channels = useChannelList();
  const when = useFormatDateTime();
  const n = useFormatNumber();
  const head = "px-4 py-2 font-medium";
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[760px] text-sm">
        <caption className="sr-only">{t("marketing.automation.pageTitle")}</caption>
        <thead>
          <tr className="border-b border-separator text-xs text-muted">
            <th className={`${head} text-start`} scope="col">
              {t("marketing.automation.name")}
            </th>
            <th className={`${head} text-start`} scope="col">
              {t("marketing.automation.statusLabel")}
            </th>
            <th className={`${head} text-start`} scope="col">
              {t("marketing.automation.trigger")}
            </th>
            <th className={`${head} text-start`} scope="col">
              {t("marketing.automation.waitColumn")}
            </th>
            <th className={`${head} text-end`} scope="col">
              {t("marketing.automation.waiting")}
            </th>
            <th className={`${head} text-end`} scope="col">
              {t("marketing.automation.delivered")}
            </th>
            <th className={`${head} text-end`} scope="col">
              {t("marketing.common.updated")}
            </th>
          </tr>
        </thead>
        <tbody>
          {items.map((a) => (
            <tr key={a.id} className="border-b border-separator last:border-b-0">
              <th className="px-4 py-2.5 text-start font-medium" scope="row">
                <Link className="text-link" to={`/marketing/automations/${a.id}`}>
                  {a.name}
                </Link>
                <span className="type-small block font-normal text-muted">
                  {channels(a.channels)}
                </span>
              </th>
              <td className="px-4 py-2.5">
                <AutomationStatusChip status={a.status} />
              </td>
              <td className="px-4 py-2.5 text-muted">
                {a.audienceName || t("marketing.automation.audienceGone")}
              </td>
              <td className="px-4 py-2.5 text-muted">
                {t("marketing.automation.waitDays", { count: a.delayDays })}
              </td>
              <td className="px-4 py-2.5 text-end tabular-nums">{n(a.waiting)}</td>
              <td className="px-4 py-2.5 text-end tabular-nums">{n(a.results.delivered)}</td>
              <td className="px-4 py-2.5 text-end text-muted">
                <time dateTime={a.updatedAt}>{when(a.updatedAt)}</time>
                <span className="type-small block">{a.updatedByName}</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
