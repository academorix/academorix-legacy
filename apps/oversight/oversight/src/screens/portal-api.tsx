import type { ImportErrorExample, PortalApiGuide } from "@academorix/oversight-api";
import { usePortalApiGuide } from "@academorix/oversight-api/react";

import { SummaryTable, type SummaryColumn } from "@/components/kit-console/summary-table";
import { Panel, QueryState } from "@/components/kit/kit";
import { PageHeader } from "@/components/kit-console/page-header";
import { Notice } from "@/components/notice/notice";
import { ActionLink } from "@/components/pressable/pressable";
import { useFmt } from "@/functions/format.function";
import { useI18n, type OversightI18nValue } from "@/components/i18n/i18n";
import { usePublicContext } from "@/functions/public.function";

/*
 * The import API for other academy software (design canvas, board PortalApi): public
 * documentation. One schema for the portal, the import API and Academorix; a key per vendor per
 * academy; counts, statuses and documents only (levels B and C): a named record never travels on
 * this API, and a field about a child as a person is refused whole. The numbers are the sample
 * authority's; the sandbox, the keys and the endpoints do not exist in the demo.
 */

type Translate = OversightI18nValue["t"];
type Fmt = ReturnType<typeof useFmt>;
type Vendor = PortalApiGuide["vendors"][number];

const WHY = ["vendor", "shape", "counts", "buy"] as const;
const WHO = ["key", "ask", "revoke", "life"] as const;
const FIELDS = ["schema", "licence", "period", "pack", "figures", "requirements", "staff"] as const;
const RECEIPT = ["key", "schema", "names", "totals", "suppression", "stored"] as const;
const VERSIONING = ["additive", "breaking", "packs", "sandbox"] as const;
const LATE = ["late", "duplicate", "same", "after"] as const;

function Points({
  prefix,
  ids,
  values,
}: {
  prefix: string;
  ids: readonly string[];
  values: Record<string, string | number>;
}) {
  const { td } = useI18n();
  return (
    <ul className="grid gap-3 md:grid-cols-2">
      {ids.map((id) => (
        <li key={id} className="space-y-0.5">
          <p className="text-sm font-semibold">{td(`${prefix}${id}.title`, "", values)}</p>
          <p className="text-sm text-muted">{td(`${prefix}${id}.body`, "", values)}</p>
        </li>
      ))}
    </ul>
  );
}

function Code({ children }: { children: string }) {
  return (
    <pre
      className="overflow-x-auto rounded-control bg-surface-secondary p-3 font-mono text-xs leading-relaxed"
      dir="ltr"
    >
      {children}
    </pre>
  );
}

/** The error table's columns. Module-level: its cells are not components defined during render. */
function errorColumns(
  t: Translate,
  td: OversightI18nValue["td"],
  n: Fmt["n"],
  date: Fmt["date"],
  values: Record<string, string>,
): SummaryColumn<ImportErrorExample>[] {
  return [
    {
      id: "code",
      header: t("oversight.portalApi.errors.code"),
      cell: (e) => (
        <bdi className="font-mono" dir="ltr">
          {e.code}
        </bdi>
      ),
    },
    {
      id: "http",
      header: t("oversight.portalApi.errors.http"),
      cell: (e) => (
        <bdi className="font-mono" dir="ltr">
          {e.http}
        </bdi>
      ),
    },
    {
      id: "says",
      header: t("oversight.portalApi.errors.says"),
      cell: (e) =>
        td(`oversight.portalApi.error.${e.code}`, e.code, {
          ...values,
          ...Object.fromEntries(
            Object.entries(e.params).map(([k, v]) => [
              k,
              typeof v === "number" ? n(v) : /^\d{4}-\d{2}-\d{2}$/.test(v) ? date(v) : v,
            ]),
          ),
        }),
    },
  ];
}

/** The vendors table's columns. Module-level: its cells are not components defined during render. */
function vendorColumns(
  t: Translate,
  td: OversightI18nValue["td"],
  text: OversightI18nValue["text"],
  n: Fmt["n"],
): SummaryColumn<Vendor>[] {
  return [
    {
      id: "name",
      header: t("oversight.portalApi.vendors.software"),
      cell: (v) => (
        <span className="block">
          {text(v.name)}
          <span className="block text-xs font-normal text-muted">
            {td(`oversight.portalApi.vendors.kind.${v.kind}`, "")}
          </span>
        </span>
      ),
    },
    {
      id: "how",
      header: t("oversight.portalApi.vendors.how"),
      cell: (v) => td(`oversight.portalApi.vendors.how.${v.how}`, ""),
    },
    {
      id: "academies",
      header: t("oversight.portalApi.vendors.academies"),
      align: "end" as const,
      cell: (v) => n(v.academies),
    },
  ];
}

function Guide({ guide }: { guide: PortalApiGuide }) {
  const { t, td, text } = useI18n();
  const { n, date } = useFmt();
  const authority = guide.authority.shortName;
  const values = {
    authority,
    scheme: text(guide.idScheme),
    api: n(guide.doors.api),
    portal: n(guide.doors.portal),
    academorix: n(guide.doors.academorix),
    total: n(guide.doors.total),
    perMinute: n(guide.limits.perMinute),
    months: n(guide.limits.keyMonths),
    overlap: n(guide.limits.overlapDays),
    breaking: n(guide.limits.breakingChangeMonths),
    version: guide.pack.version,
    next: guide.pack.next.version,
    from: date(guide.pack.next.from),
    floor: n(guide.floor),
    rateBase: n(guide.rateBase),
    schema: guide.schema,
    sandbox: n(guide.sandbox.academies),
    academy: text(guide.late.academy.name),
    daysLate: n(guide.late.daysLate),
    since: date(guide.late.figuresFrom),
  };
  const errorCols = errorColumns(t, td, n, date, values);
  const body = `POST /v1/submissions\n{ "schema": "${guide.schema}",\n  "academy": { "licence_number": "${guide.hardCase.licenceNumber}" },\n  "figures": [ … ],\n  "athletes": [ { "name": "…", "age_band": "8_11" } ]\n}`;
  const response = `422 names_not_accepted\n{ "error": "names_not_accepted",\n  "message": "${td("oversight.portalApi.error.names_not_accepted", "", values)}",\n  "field": "${guide.hardCase.field}" }`;
  const vendors = vendorColumns(t, td, text, n);
  return (
    <div className="space-y-5">
      <PageHeader
        description={t("oversight.portalApi.lead", values)}
        title={t("oversight.portalApi.title")}
      />
      <p className="-mt-2 text-sm text-muted">{t("oversight.portalApi.subtitle")}</p>

      <Panel title={t("oversight.portalApi.why.title")}>
        <Points ids={WHY} prefix="oversight.portalApi.why." values={values} />
      </Panel>
      <Panel title={t("oversight.portalApi.who.title")}>
        <Points ids={WHO} prefix="oversight.portalApi.who." values={values} />
      </Panel>

      <Panel title={t("oversight.portalApi.submission.title", { version: n(1) })}>
        <dl className="divide-y divide-separator text-sm">
          {FIELDS.map((f) => (
            <div key={f} className="grid gap-1 py-2 sm:grid-cols-[12rem_10rem_minmax(0,1fr)]">
              <dt className="font-mono" dir="ltr">
                {td(`oversight.portalApi.field.${f}.name`, "")}
              </dt>
              <dd className="text-muted">{td(`oversight.portalApi.field.${f}.type`, "")}</dd>
              <dd>{td(`oversight.portalApi.field.${f}.rule`, "", values)}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-3 text-sm font-semibold">{t("oversight.portalApi.submission.never")}</p>
        <p className="text-sm text-muted">{t("oversight.portalApi.submission.unknown")}</p>
      </Panel>

      <Panel title={t("oversight.portalApi.receipt.title")}>
        <ol className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {RECEIPT.map((r, i) => (
            <li key={r} className="rounded-control bg-surface-secondary p-3 text-sm">
              <span className="block font-semibold">
                {n(i + 1)}. {td(`oversight.portalApi.receipt.${r}.title`, "")}
              </span>
              <span className="block text-muted">
                {td(`oversight.portalApi.receipt.${r}.body`, "", values)}
              </span>
            </li>
          ))}
        </ol>
        <p className="mt-3 text-sm">
          <span className="font-semibold">{t("oversight.portalApi.receipt.refusal")}</span>{" "}
          <span className="text-muted">{t("oversight.portalApi.receipt.nothing")}</span>
        </p>
        <p className="text-sm text-muted">{t("oversight.portalApi.receipt.then", values)}</p>
      </Panel>

      <Panel title={t("oversight.portalApi.errors.title")}>
        <SummaryTable
          caption={t("oversight.portalApi.errors.title")}
          columns={errorCols}
          getRowId={(e) => e.code}
          minWidth={560}
          rows={guide.errors}
        />
        <p className="mt-2 text-xs text-muted">{t("oversight.portalApi.errors.sameSentence")}</p>
      </Panel>

      <div className="grid gap-5 md:grid-cols-2">
        <Panel title={t("oversight.portalApi.versioning.title")}>
          <ul className="space-y-2 text-sm">
            {VERSIONING.map((v) => (
              <li key={v}>
                <span className="block font-semibold">
                  {td(`oversight.portalApi.versioning.${v}.title`, "", values)}
                </span>
                <span className="text-muted">
                  {td(`oversight.portalApi.versioning.${v}.body`, "", values)}
                </span>
              </li>
            ))}
          </ul>
        </Panel>
        <Panel title={t("oversight.portalApi.late.title")}>
          <ul className="space-y-2 text-sm">
            {LATE.map((v) => (
              <li key={v}>
                <span className="block font-semibold">
                  {td(`oversight.portalApi.late.${v}.title`, "", values)}
                </span>
                <span className="text-muted">
                  {td(`oversight.portalApi.late.${v}.body`, "", values)}
                </span>
              </li>
            ))}
          </ul>
        </Panel>
      </div>

      <Panel title={t("oversight.portalApi.hard.title")}>
        <div className="space-y-3">
          <Code>{body}</Code>
          <Code>{response}</Code>
          <Notice kind="info" title={t("oversight.portalApi.hard.nothing")}>
            {t("oversight.portalApi.hard.dropped")}
          </Notice>
          <p className="text-sm">
            <span className="font-semibold">{t("oversight.portalApi.hard.told")}</span>{" "}
            <span className="text-muted">{t("oversight.portalApi.hard.toldBody", values)}</span>
          </p>
          <p className="text-sm text-muted">{t("oversight.portalApi.hard.second")}</p>
        </div>
      </Panel>

      <Panel title={t("oversight.portalApi.vendors.title", { authority })}>
        <SummaryTable
          caption={t("oversight.portalApi.vendors.title", { authority })}
          columns={vendors}
          getRowId={(v) => v.name.en}
          minWidth={480}
          rows={guide.vendors}
        />
        <p className="mt-2 text-xs text-muted">{t("oversight.portalApi.vendors.note")}</p>
      </Panel>
      <ActionLink href="/portal">{t("oversight.portalApi.portal")}</ActionLink>
    </div>
  );
}

export function PortalApiScreen() {
  // The public layout's context is only needed so the page sits inside it.
  usePublicContext();
  const guide = usePortalApiGuide();
  return (
    <QueryState query={guide} rows={10}>
      {(data) => <Guide guide={data} />}
    </QueryState>
  );
}
