import type { ContactImport } from "@academorix/api";
import { useContactImports, useImportContacts } from "@academorix/api/react";
import {
  CONTACT_IMPORT_MAX_ROWS,
  MARKETING_CHANNELS,
  parseContactCsv,
  type MarketingChannel,
} from "@academorix/domain";
import { Checkbox, Description, Label, TextArea, TextField } from "@heroui/react";
import { DropZone } from "@heroui-pro/react/drop-zone";
import { useState } from "react";

import { Notice, SummaryTable } from "@/components/platform";
import { notify } from "@/components/platform/notify";
import { useT, useTn } from "@/components/i18n/i18n";

import { ResourceDrawer, RouteDrawer, RouteOverlayForm, useRouteOverlay } from "../drawer";
import { MetricKpi } from "../analytics/metric-kpi";
import { ErrorNote, RowsSkeleton } from "../ui";
import { useChannelAvailability } from "./campaign-wizard/steps";
import {
  CheckList,
  useChannelLabel,
  useChannelList,
  useErrorText,
  useFormatDateTime,
  useFormatNumber,
} from "./shared";

/*
 * /marketing/audiences/import — CSV contact import with double opt-in (row 2.75). Only the
 * email column is read (the count shown here is parsed in the browser; the server parses again).
 * Imported people get `import_declared`, which is never an opt-in: each is emailed a link and
 * only their click records the opt-in. Minors are never imported (the server keeps guardians and
 * adult athletes only and shows them in "not eligible", unnamed). Results are counts only.
 */
export function ContactImportRoute() {
  const t = useT();
  return (
    <RouteDrawer ariaLabel={t("marketing.import.title")} size="lg">
      <ContactImportForm />
    </RouteDrawer>
  );
}

function ContactImportForm() {
  const t = useT();
  const tn = useTn();
  const errorText = useErrorText();
  const overlay = useRouteOverlay();
  const label = useChannelLabel();
  const availability = useChannelAvailability();
  const run = useImportContacts();
  const [file, setFile] = useState<{ name: string; csv: string } | null>(null);
  const [channels, setChannels] = useState<MarketingChannel[]>(["email"]);
  const [evidence, setEvidence] = useState("");
  const [attested, setAttested] = useState(false);
  const [result, setResult] = useState<ContactImport | null>(null);
  const parsed = file ? parseContactCsv(file.csv) : null;
  const tooMany = (parsed?.rows ?? 0) > CONTACT_IMPORT_MAX_ROWS;
  const ready =
    !!parsed &&
    parsed.emails.length > 0 &&
    !tooMany &&
    channels.length > 0 &&
    evidence.trim().length >= 5 &&
    attested;

  const readCsv = (f: File) => {
    void f
      .text()
      .then((csv) => setFile({ name: f.name, csv }))
      .catch(() => notify.danger(t("marketing.import.unreadable")));
  };

  const submit = async () => {
    if (!file || !ready) return;
    try {
      const r = await run.mutateAsync({ csv: file.csv, channels, evidence: evidence.trim() });
      setResult(r);
      notify.success(t("marketing.import.done", { n: r.invited }));
    } catch (e) {
      notify.danger(t("marketing.import.failed"), { description: errorText(e) });
    }
  };

  return (
    <ResourceDrawer
      primary={
        result
          ? { label: t("marketing.wizard.done"), onPress: () => overlay.handleSuccess() }
          : {
              label: t("marketing.import.submit"),
              onPress: () => void submit(),
              isPending: run.isPending,
              isDisabled: !ready,
            }
      }
      cancelLabel={t("marketing.common.cancel")}
      subtitle={t("marketing.import.subtitle")}
      title={t("marketing.import.title")}
    >
      {result ? (
        <ImportSummary r={result} />
      ) : (
        <RouteOverlayForm
          className="space-y-5"
          id="contact-import-form"
          isDirty={!!file || evidence.length > 0}
          onSubmit={() => void submit()}
        >
          <Notice kind="info">{t("marketing.import.how", { max: CONTACT_IMPORT_MAX_ROWS })}</Notice>
          <div className="space-y-2">
            <DropZone>
              <DropZone.Area
                aria-label={t("marketing.import.file")}
                onDrop={(e) => {
                  const item = e.items.find((i) => i.kind === "file");
                  if (item && item.kind === "file") void item.getFile().then(readCsv);
                }}
              >
                <DropZone.Trigger>
                  {file ? t("marketing.import.otherFile") : t("marketing.import.chooseFile")}
                </DropZone.Trigger>
              </DropZone.Area>
              <DropZone.Input
                accept=".csv,text/csv"
                aria-label={t("marketing.import.file")}
                onSelect={(list) => {
                  const f = list[0];
                  if (f) readCsv(f);
                }}
              />
            </DropZone>
            {parsed ? (
              <p className="type-small" aria-live="polite">
                {t("marketing.import.parsed", {
                  file: file!.name,
                  rows: parsed.rows,
                  emails: parsed.emails.length,
                  invalid: parsed.invalid,
                })}
              </p>
            ) : null}
            {tooMany ? (
              <Notice kind="danger" role="alert">
                {t("marketing.import.tooMany", { max: CONTACT_IMPORT_MAX_ROWS })}
              </Notice>
            ) : null}
          </div>
          <CheckList
            description={t("marketing.import.channelsHint")}
            label={t("marketing.import.channels")}
            options={MARKETING_CHANNELS.map((c) => ({
              id: c,
              label: label(c),
              isDisabled: !availability[c].available,
            }))}
            value={channels}
            onChange={setChannels}
          />
          <TextField isRequired value={evidence} onChange={setEvidence}>
            <Label>{t("marketing.import.evidence")}</Label>
            <TextArea maxLength={200} rows={2} />
            <Description>{t("marketing.import.evidenceHint")}</Description>
          </TextField>
          <Checkbox isSelected={attested} onChange={setAttested}>
            <Checkbox.Content>
              <Checkbox.Control>
                <Checkbox.Indicator />
              </Checkbox.Control>
              <Label>{tn("marketing.import.attest")}</Label>
            </Checkbox.Content>
          </Checkbox>
        </RouteOverlayForm>
      )}
      <ImportHistory />
    </ResourceDrawer>
  );
}

function ImportSummary({ r }: { r: ContactImport }) {
  const t = useT();
  const tiles: [
    "invited" | "already" | "optedOut" | "notEligible" | "unmatched" | "invalid",
    number,
  ][] = [
    ["invited", r.invited],
    ["already", r.already],
    ["optedOut", r.optedOut],
    ["notEligible", r.notEligible],
    ["unmatched", r.unmatched],
    ["invalid", r.invalid],
  ];
  return (
    <div className="space-y-3" data-testid="contact-import-result">
      <p className="type-small">{t("marketing.import.resultNote")}</p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {tiles.map(([k, v]) => (
          <MetricKpi
            key={k}
            detail={t(`marketing.import.count.${k}Hint`)}
            label={t(`marketing.import.count.${k}`)}
            value={v}
          />
        ))}
      </div>
    </div>
  );
}

function ImportHistory() {
  const t = useT();
  const n = useFormatNumber();
  const when = useFormatDateTime();
  const list = useChannelList();
  const q = useContactImports();
  if (q.isError) return <ErrorNote error={q.error} onRetry={() => void q.refetch()} />;
  if (!q.data) return <RowsSkeleton label={t("marketing.import.loading")} rows={2} />;
  if (q.data.items.length === 0) return null;
  return (
    <section aria-label={t("marketing.import.history")} className="mt-6 space-y-1">
      <h3 className="type-label text-muted">{t("marketing.import.history")}</h3>
      <SummaryTable
        caption={t("marketing.import.history")}
        columns={[
          {
            id: "at",
            header: t("marketing.results.at"),
            cell: (r) => <time dateTime={r.createdAt}>{when(r.createdAt)}</time>,
          },
          { id: "by", header: t("marketing.import.by"), cell: (r) => r.createdByName },
          { id: "channels", header: t("marketing.import.channels"), cell: (r) => list(r.channels) },
          {
            id: "invited",
            header: t("marketing.import.count.invited"),
            align: "end",
            cell: (r) => n(r.invited),
          },
          {
            id: "sent",
            header: t("marketing.import.sent"),
            align: "end",
            cell: (r) => n(r.sent),
          },
          {
            id: "confirmed",
            header: t("marketing.import.confirmed"),
            align: "end",
            cell: (r) => n(r.confirmed),
          },
        ]}
        getRowId={(r) => r.id}
        minWidth={560}
        rows={q.data.items}
      />
    </section>
  );
}
