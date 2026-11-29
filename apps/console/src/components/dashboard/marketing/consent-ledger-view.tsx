import { CONSENT_SOURCES, MARKETING_CHANNELS } from "@academorix/domain";
import type { ConsentValue, MarketingChannel } from "@academorix/domain";
import type { ConsentLedgerQuery } from "@academorix/api";
import { useConsentLedger } from "@academorix/api/react";
import { CircleCheck, CircleXmark, Clock } from "@gravity-ui/icons";
import { Button, Card, Input, Label, TextField } from "@heroui/react";
import { useMemo, useState } from "react";

import { useT } from "@/components/i18n/i18n";

import { ALL, useDebounced } from "../filters";
import { EnumCombobox } from "../pickers";
import { ResourceTable, useResource, type ResourceColumn } from "../crud";
import { ToneChip } from "../tone-chip";
import { ErrorNote, PageHeader } from "../ui";
import { filterLedger, type ConsentLedgerRow } from "./consent-ledger-model";
import { useChannelLabel, useFormatDateTime } from "./shared";

/*
 * /marketing/consent (row R1-96) — the consent ledger: who said yes or no, on which channel,
 * when, from which source and to which wording version. Read-only; the server limits it to
 * `marketing.view` staff and to adults. Reads `GET /marketing/consent` through `useConsentLedger`.
 */

const VALUES: readonly ConsentValue[] = ["opt_in", "opt_out", "pending_double_opt_in"];

function ValueChip({ value }: { value: ConsentValue }) {
  const t = useT();
  const label = t(`marketing.consent.value.${value}`);
  if (value === "opt_in") return <ToneChip icon={CircleCheck} label={label} tone="success" />;
  if (value === "opt_out") return <ToneChip icon={CircleXmark} label={label} tone="danger" />;
  return <ToneChip icon={Clock} label={label} tone="warning" />;
}

export function ConsentLedgerView() {
  const t = useT();
  const when = useFormatDateTime();
  const channelLabel = useChannelLabel();
  const [channel, setChannel] = useState<string>(ALL);
  const [value, setValue] = useState<string>(ALL);
  const [source, setSource] = useState<string>(ALL);
  const [search, setSearch] = useState("");

  const debouncedSearch = useDebounced(search.trim(), 300);
  const sig = [channel, value, source, debouncedSearch].join("|");
  // Pages already loaded for the current filters; a filter change starts again from the newest.
  const [paged, setPaged] = useState<{
    sig: string;
    cursor: string | undefined;
    before: readonly ConsentLedgerRow[];
  }>({ sig, cursor: undefined, before: [] });
  const page = paged.sig === sig ? paged : { sig, cursor: undefined, before: [] };

  const query: ConsentLedgerQuery = {
    channel: channel === ALL ? undefined : (channel as MarketingChannel),
    value: value === ALL ? undefined : (value as ConsentValue),
    source: source === ALL ? undefined : (source as ConsentLedgerRow["source"]),
    search: debouncedSearch || undefined,
    cursor: page.cursor,
    limit: 200,
  };
  const q = useConsentLedger(query);
  const current = q.data?.items as readonly ConsentLedgerRow[] | undefined;
  const rows = useMemo(
    () => (current ? [...page.before, ...current] : undefined),
    [page.before, current],
  );
  const nextCursor = q.data?.nextCursor ?? null;
  const loadMore = () => {
    if (!nextCursor || !rows) return;
    setPaged({ sig, cursor: nextCursor, before: rows });
  };

  const shown = useMemo(
    () =>
      filterLedger(rows ?? [], {
        channel: channel === ALL ? null : (channel as MarketingChannel),
        value: value === ALL ? null : (value as ConsentValue),
        source: source === ALL ? null : (source as ConsentLedgerRow["source"]),
        search: debouncedSearch,
      }),
    [rows, channel, value, source, debouncedSearch],
  );

  const resource = useResource<ConsentLedgerRow>({
    noun: t("marketing.consent.noun"),
    plural: t("marketing.consent.plural"),
    module: "M10",
    list: { ...q, data: shown },
  });

  const columns: readonly ResourceColumn<ConsentLedgerRow>[] = [
    {
      id: "person",
      header: t("marketing.consent.person"),
      isPrimary: true,
      sortable: true,
      value: (r) => r.name,
      cell: (r) => <span className="font-semibold">{r.name}</span>,
    },
    {
      id: "channel",
      header: t("marketing.consent.channel"),
      card: "subtitle",
      value: (r) => channelLabel(r.channel),
    },
    {
      id: "value",
      header: t("marketing.consent.answer"),
      card: "status",
      value: (r) => t(`marketing.consent.value.${r.value}`),
      cell: (r) => <ValueChip value={r.value} />,
    },
    {
      id: "source",
      header: t("marketing.consent.source"),
      card: "field",
      value: (r) => t(`marketing.consent.source.${r.source}`),
    },
    {
      id: "textVersion",
      header: t("marketing.consent.textVersion"),
      card: "field",
      value: (r) => r.textVersion ?? "—",
    },
    {
      id: "at",
      header: t("marketing.consent.when"),
      align: "end",
      sortable: true,
      card: "field",
      value: (r) => r.at,
      cell: (r) => <time dateTime={r.at}>{when(r.at)}</time>,
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        description={t("marketing.consent.pageDescription")}
        title={t("marketing.consent.pageTitle")}
      />
      {q.isError ? <ErrorNote error={q.error} onRetry={() => void q.refetch()} /> : null}
      {
        <Card className="gap-0 p-0">
          <div className="flex flex-wrap items-end gap-3 border-b border-separator px-4 py-3">
            <TextField className="w-64" value={search} onChange={setSearch}>
              <Label>{t("marketing.consent.searchLabel")}</Label>
              <Input placeholder={t("marketing.consent.searchPlaceholder")} />
            </TextField>
            <EnumCombobox
              allLabel={t("marketing.consent.allChannels")}
              className="w-48"
              label={t("marketing.consent.channel")}
              options={MARKETING_CHANNELS.map((c) => ({ id: c, label: channelLabel(c) }))}
              value={channel}
              onChange={(v) => setChannel(v ?? ALL)}
            />
            <EnumCombobox
              allLabel={t("marketing.consent.allAnswers")}
              className="w-56"
              label={t("marketing.consent.answer")}
              options={VALUES.map((v) => ({ id: v, label: t(`marketing.consent.value.${v}`) }))}
              value={value}
              onChange={(v) => setValue(v ?? ALL)}
            />
            <EnumCombobox
              allLabel={t("marketing.consent.allSources")}
              className="w-56"
              label={t("marketing.consent.source")}
              options={CONSENT_SOURCES.map((s) => ({
                id: s,
                label: t(`marketing.consent.source.${s}`),
              }))}
              value={source}
              onChange={(v) => setSource(v ?? ALL)}
            />
          </div>
          <ResourceTable
            ariaLabel={t("marketing.consent.pageTitle")}
            columns={columns}
            csvFilename="marketing-consent-ledger"
            empty={{
              title: t("marketing.consent.empty"),
              description: t("marketing.consent.emptyHint"),
              illustration: "onboarding",
            }}
            getRowId={(r) => r.id}
            initialSort={{ column: "at", direction: "descending" }}
            resource={resource}
          />
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-separator px-4 py-3">
            <p className="type-small text-muted">
              {nextCursor ? t("marketing.consent.moreHint") : t("marketing.consent.csvLoadedOnly")}
            </p>
            {nextCursor ? (
              <Button isPending={q.isFetching} size="sm" variant="secondary" onPress={loadMore}>
                {t("marketing.consent.loadMore")}
              </Button>
            ) : null}
          </div>
        </Card>
      }
    </div>
  );
}
