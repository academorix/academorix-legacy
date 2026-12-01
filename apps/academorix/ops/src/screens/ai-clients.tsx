import type { AiClientBlock } from "@academorix/api";
import {
  useBlockAiClient,
  useOperatorAiClientBlocks,
  useUnblockAiClient,
} from "@academorix/api/react";
import { type DataGridColumn } from "@heroui-pro/react/data-grid";
import { Button, Description, FieldError, Input, Label, TextField } from "@heroui/react";
import { useState } from "react";

import { OpsGrid } from "@/components/ops-grid/ops-grid";
import { CLIENT_ID_PROBLEM_KEY, clientIdProblem, KILL_SWITCH_LEVELS } from "@/functions/ai-clients";
import { useI18n } from "@/components/i18n/i18n";
import {
  Empty,
  LoadError,
  Loading,
  PageHeader,
  ReasonDialog,
  RefreshAction,
  Section,
} from "@/components/ui";

type I18n = ReturnType<typeof useI18n>;

/*
 * Ops > AI > Assistant apps (ACA-2746, kill switch level 5): the outside assistant apps (MCP
 * clients, by their connector id or OAuth client id) an operator blocked in every academy. The
 * server reads the list on every request an app makes, so a block answers that app's very next
 * request with fixed words, everywhere. Every operator reads; `platform_config` blocks and unblocks
 * (with a fresh second factor and a reason, both checked by the server, which also answers
 * `canEdit`). The other four switches are listed with where each is turned off; this page changes
 * only the fifth. Nothing is kept in storage.
 */

/** The grid's columns. A module-level function, not a component's local: its cells are not components defined during render. */
function blockColumns({
  t,
  format,
  canEdit,
  onUnblock,
}: Pick<I18n, "t" | "format"> & {
  canEdit: boolean;
  onUnblock: (b: AiClientBlock) => void;
}): DataGridColumn<AiClientBlock>[] {
  const columns: DataGridColumn<AiClientBlock>[] = [
    {
      id: "client",
      header: t("ops.ai.clients.col.client"),
      isRowHeader: true,
      cell: (b) => (
        <code className="break-all" dir="ltr">
          {b.clientId}
        </code>
      ),
    },
    {
      id: "reason",
      header: t("ops.ai.clients.col.reason"),
      cell: (b) => (
        <span className="text-sm" dir="auto">
          {b.reason}
        </span>
      ),
    },
    {
      id: "by",
      header: t("ops.ai.clients.col.by"),
      cell: (b) => (
        <code className="text-xs text-muted" dir="ltr">
          {b.blockedBy}
        </code>
      ),
    },
    {
      id: "at",
      header: t("ops.ai.clients.col.at"),
      cellClassName: "tabular-nums",
      cell: (b) => format.date(b.blockedAt),
    },
  ];
  if (!canEdit) return columns;
  return [
    ...columns,
    {
      id: "actions",
      header: t("ops.ai.clients.col.actions"),
      align: "end",
      cell: (b) => (
        <Button
          aria-label={t("ops.ai.clients.unblockAria", { client: b.clientId })}
          size="sm"
          variant="secondary"
          onPress={() => onUnblock(b)}
        >
          {t("ops.ai.clients.unblock")}
        </Button>
      ),
    },
  ];
}

export function AiClientsScreen() {
  const { t, format } = useI18n();
  const q = useOperatorAiClientBlocks();
  const block = useBlockAiClient();
  const unblock = useUnblockAiClient();
  const [blocking, setBlocking] = useState(false);
  const [clientId, setClientId] = useState("");
  const [target, setTarget] = useState<AiClientBlock | null>(null);
  if (q.isPending) return <Loading />;
  if (q.isError) return <LoadError onRetry={() => void q.refetch()} />;
  const { blocks, canEdit } = q.data;
  const problem = clientIdProblem(clientId);
  const columns = blockColumns({ t, format, canEdit, onUnblock: setTarget });

  const closeBlock = () => {
    block.reset();
    setClientId("");
    setBlocking(false);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        actions={
          <>
            <RefreshAction isPending={q.isFetching} onRefresh={() => void q.refetch()} />
            {canEdit ? (
              <Button variant="danger" onPress={() => setBlocking(true)}>
                {t("ops.ai.clients.block")}
              </Button>
            ) : null}
          </>
        }
        description={t("ops.ai.clients.desc")}
        title={t("ops.ai.clients.title")}
      />
      {canEdit ? null : <p className="text-sm text-muted">{t("ops.ai.clients.readOnly")}</p>}
      <p className="text-sm text-muted" role="status">
        {t("ops.ai.clients.count", { count: blocks.length })}
      </p>
      {blocks.length === 0 ? (
        <Empty>{t("ops.ai.clients.empty")}</Empty>
      ) : (
        <OpsGrid<AiClientBlock>
          aria-label={t("ops.ai.clients.title")}
          columns={columns}
          contentClassName="min-w-[760px]"
          data={[...blocks]}
          getRowId={(b) => b.clientId}
        />
      )}
      <Section title={t("ops.ai.clients.levels")}>
        <ol className="space-y-2 text-sm">
          {KILL_SWITCH_LEVELS.map((l, i) => (
            <li key={l.id} className="flex gap-3">
              <span aria-hidden className="w-5 shrink-0 tabular-nums text-muted">
                {format.number(i + 1)}
              </span>
              <span className="min-w-0">
                <span className="font-medium">{t(l.labelKey)}</span>
                <span className="block text-muted">{t(l.whereKey)}</span>
              </span>
            </li>
          ))}
        </ol>
        <p className="mt-3 text-xs text-muted">{t("ops.ai.clients.limits")}</p>
      </Section>
      <ReasonDialog
        body={t("ops.ai.clients.blockBody")}
        canConfirm={problem === null}
        confirmLabel={t("ops.ai.clients.blockConfirm")}
        danger
        error={block.error}
        isOpen={blocking}
        isPending={block.isPending}
        title={t("ops.ai.clients.block")}
        onClose={closeBlock}
        onConfirm={(reason) => block.mutate({ clientId, reason }, { onSuccess: closeBlock })}
      >
        <TextField
          isInvalid={clientId !== "" && problem !== null}
          isRequired
          name="clientId"
          value={clientId}
          onChange={setClientId}
        >
          <Label>{t("ops.ai.clients.idLabel")}</Label>
          <Input autoComplete="off" dir="ltr" spellCheck={false} />
          <Description>{t("ops.ai.clients.idHint")}</Description>
          <FieldError>{problem ? t(CLIENT_ID_PROBLEM_KEY[problem]) : null}</FieldError>
        </TextField>
      </ReasonDialog>
      <ReasonDialog
        body={target ? t("ops.ai.clients.unblockBody", { client: target.clientId }) : undefined}
        confirmLabel={t("ops.ai.clients.unblock")}
        error={unblock.error}
        isOpen={target !== null}
        isPending={unblock.isPending}
        title={t("ops.ai.clients.unblockTitle")}
        onClose={() => {
          unblock.reset();
          setTarget(null);
        }}
        onConfirm={(reason) => {
          if (!target) return;
          unblock.mutate(
            { clientId: target.clientId, reason },
            { onSuccess: () => setTarget(null) },
          );
        }}
      />
    </div>
  );
}
