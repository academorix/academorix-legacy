import type { OversightSession, PlanBand, PlanView } from "@academorix/oversight-api";
import {
  useAcceptQuote,
  useChooseHosting,
  useIntentKey,
  usePlan,
  useRequestBriefing,
} from "@academorix/oversight-api/react";
import { ArrowDownToLine, Check, CircleCheck, Comment } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { clsx } from "clsx";
import { useState } from "react";

import { ExportStatusSheet, useExportRun } from "@/components/export-run/export-run";
import { HostingPicker } from "@/components/hosting-picker/hosting-picker";
import { PersonLine, QueryState } from "@/components/kit/kit";
import { StatusChip } from "@/components/kit-console/status-chip";
import { Notice } from "@/components/notice/notice";
import { OverlayConfirm } from "@/components/overlay/overlay";
import { Block, Field, Ltr, SettingsPage, useFail } from "@/components/settings/parts";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { notify } from "@/components/notify/notify";

/*
 * Settings: plan and contract (design canvas, board CcPricing). The annual fee is priced by the
 * number of academies the authority oversees, never by officials; the four bands, the band the
 * authority is in, what every band includes and what is free for academies and vendors; the
 * quote worked out by the server (every amount an integer in minor units, shown through the
 * formatter in the profile's currency); where the data lives (one choice with the pilot's
 * set-up); and the contract summary. Accepting the quote and asking for a briefing are kept by
 * the fixture; no contract exists and nobody is told.
 */

const INCLUDED = ["command", "inspector", "register", "packs", "hosting"] as const;
const FREE = ["link", "portal", "api"] as const;

function BandCard({ band, current, plan }: { band: PlanBand; current: boolean; plan: PlanView }) {
  const { t, text, format } = useI18n();
  const { n } = useFmt();
  return (
    <li
      className={clsx(
        "flex min-w-0 flex-col gap-1 rounded-surface border p-3.5",
        current ? "border-foreground bg-surface-secondary" : "border-separator",
      )}
    >
      <p className="text-sm font-semibold">
        {t("oversight.pricing.band.upTo", { count: n(band.upTo) })}
      </p>
      <p className="text-xs text-muted">{text(band.who)}</p>
      {current ? (
        <p className="flex items-center gap-1 text-xs font-semibold">
          <Check aria-hidden className="size-3.5 text-success" />
          {t("oversight.pricing.band.yours", { count: n(plan.academies) })}
        </p>
      ) : null}
      <p className="mt-1 text-lg font-semibold">
        {format.money({ amountMinor: band.feeMinor, currency: plan.currency })}
        <span className="ms-1 text-xs font-normal text-muted">{t("oversight.pricing.aYear")}</span>
      </p>
    </li>
  );
}

function QuoteRow({
  label,
  value,
  strong = false,
}: {
  label: string;
  value: string;
  strong?: boolean;
}) {
  return (
    <div
      className={clsx(
        "flex items-baseline justify-between gap-4 py-2 text-sm",
        strong && "border-t border-separator font-semibold",
      )}
    >
      <dt className={strong ? undefined : "text-muted"}>{label}</dt>
      <dd className="text-end whitespace-nowrap" dir="ltr">
        {value}
      </dd>
    </div>
  );
}

function PlanBody({ plan, session }: { plan: PlanView; session: OversightSession }) {
  const { t, text, format } = useI18n();
  const { date, n } = useFmt();
  const accept = useAcceptQuote();
  const choose = useChooseHosting();
  const briefing = useRequestBriefing();
  // One intent per decision: a retry after a lost answer replays the first attempt, so the quote
  // is accepted once and the briefing asked for once.
  const acceptKey = useIntentKey();
  const chooseKey = useIntentKey();
  const briefingKey = useIntentKey();
  const fail = useFail("oversight.settings.error.");
  const [confirming, setConfirming] = useState(false);
  // The contract summary is a file the server makes (the plan and contract summary export).
  const exportRun = useExportRun("export_contract", t("oversight.report.export_contract.title"));
  const money = (amountMinor: number) => format.money({ amountMinor, currency: plan.currency });
  const q = plan.quote;
  const band = plan.bands.find((b) => b.id === plan.band)!;
  const region = text(plan.hosting.region);
  const cell = text(plan.hosting.cell);

  const summary: { label: string; value: string }[] = [
    {
      label: t("oversight.pricing.contract.authority"),
      value: t("oversight.pricing.contract.authorityValue", { name: text(plan.authority.name) }),
    },
    {
      label: t("oversight.pricing.contract.term"),
      value: t("oversight.pricing.contract.termValue", { months: n(plan.contract.termMonths) }),
    },
    {
      label: t("oversight.pricing.contract.hosting"),
      value: t("oversight.pricing.contract.hostingValue", {
        cell,
        provider: plan.hosting.providerRegion,
        region,
      }),
    },
    {
      label: t("oversight.pricing.contract.assistant"),
      value: t("oversight.pricing.contract.assistantValue"),
    },
    {
      label: t("oversight.pricing.contract.before"),
      value: t("oversight.pricing.contract.beforeValue"),
    },
    {
      label: t("oversight.pricing.contract.academies"),
      value: t("oversight.pricing.contract.academiesValue", { count: n(plan.academies) }),
    },
  ];

  return (
    <SettingsPage
      actions={
        plan.can.accept ? (
          <Button size="sm" variant="primary" onPress={() => setConfirming(true)}>
            {t("oversight.pricing.accept")}
          </Button>
        ) : q.accepted ? (
          <StatusChip
            icon={CircleCheck}
            label={t("oversight.pricing.accepted", { date: date(q.accepted.at) })}
            tone="success"
          />
        ) : null
      }
      description={t("oversight.pricing.description", { authority: session.authority.shortName })}
      title={t("oversight.settings.nav.plan")}
    >
      <Block title={t("oversight.pricing.bands.title")}>
        <p className="-mt-1 text-sm text-muted">{t("oversight.pricing.bands.hint")}</p>
        <ul className="grid gap-2.5 sm:grid-cols-2">
          {plan.bands.map((b) => (
            <BandCard key={b.id} band={b} current={b.id === plan.band} plan={plan} />
          ))}
        </ul>
      </Block>

      <div className="grid gap-5 md:grid-cols-2">
        <Block title={t("oversight.pricing.included.title")}>
          <ul className="space-y-1.5 text-sm">
            {INCLUDED.map((i) => (
              <li key={i} className="flex gap-2">
                <Check aria-hidden className="mt-1 size-4 shrink-0 text-success" />
                {t(`oversight.pricing.included.${i}`, {
                  cell,
                  provider: plan.hosting.providerRegion,
                })}
              </li>
            ))}
            <li className="flex gap-2">
              <Check aria-hidden className="mt-1 size-4 shrink-0 text-success" />
              {text(plan.supportLine)}
            </li>
          </ul>
        </Block>
        <Block title={t("oversight.pricing.free.title")}>
          <ul className="space-y-1.5 text-sm">
            {FREE.map((i) => (
              <li key={i} className="flex gap-2">
                <Check aria-hidden className="mt-1 size-4 shrink-0 text-success" />
                {t(`oversight.pricing.free.${i}`)}
              </li>
            ))}
          </ul>
          <p className="text-sm font-semibold">{t("oversight.pricing.free.safety")}</p>
        </Block>
      </div>

      <Block title={t("oversight.pricing.quote.title")}>
        <dl className="divide-y divide-separator">
          <QuoteRow
            label={t("oversight.pricing.quote.annual", { count: n(band.upTo) })}
            value={money(q.annualMinor)}
          />
          <QuoteRow label={t("oversight.pricing.quote.setup")} value={money(q.setupMinor)} />
          <QuoteRow
            label={t("oversight.pricing.quote.hosting", { cell })}
            value={
              q.hostingMinor === null ? t("oversight.hosting.included") : money(q.hostingMinor)
            }
          />
          <QuoteRow
            label={t("oversight.pricing.quote.vat", { percent: n(q.vatPercent) })}
            value={money(q.vatMinor)}
          />
          <QuoteRow
            strong
            label={t("oversight.pricing.quote.firstYear")}
            value={money(q.firstYearMinor)}
          />
        </dl>
        <HostingPicker
          disabled={!plan.can.chooseHosting || q.accepted !== null}
          hosting={plan.hosting}
          onChange={(choice) => choose.mutate({ choice }, { intentKey: chooseKey, onError: fail })}
        />
        <p className="text-sm text-muted">{t("oversight.pricing.ownServers", { region })}</p>
        <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-muted">
          <span>{t("oversight.pricing.quote.ref")}</span>
          <Ltr>{q.reference}</Ltr>
          <span>
            · {t("oversight.pricing.quote.valid", { date: date(q.validTo) })} ·{" "}
            {t("oversight.pricing.quote.preparedFor")}
          </span>
          <PersonLine person={q.preparedFor} />
        </p>
      </Block>

      <Block title={t("oversight.pricing.contract.title")}>
        <dl className="grid gap-3 sm:grid-cols-2">
          {summary.map((s) => (
            <Field key={s.label} label={s.label}>
              {s.value}
            </Field>
          ))}
        </dl>
        {plan.briefingRequested ? (
          <Notice
            kind="success"
            title={t("oversight.pricing.briefing.asked", {
              date: date(plan.briefingRequested.at),
            })}
          />
        ) : null}
        <div className="flex flex-wrap gap-2">
          <Button
            isPending={exportRun.isPending}
            size="sm"
            variant="secondary"
            onPress={() => exportRun.start("csv")}
          >
            <ArrowDownToLine aria-hidden className="size-4" />
            {t("oversight.pricing.contract.download")}
          </Button>
          <Button
            isDisabled={plan.briefingRequested !== null}
            isPending={briefing.isPending}
            size="sm"
            variant="secondary"
            onPress={() =>
              briefing.mutate(
                {},
                {
                  intentKey: briefingKey,
                  onSuccess: () => notify.success(t("oversight.pricing.briefing.done")),
                  onError: fail,
                },
              )
            }
          >
            <Comment aria-hidden className="size-4" />
            {t("oversight.pricing.briefing.ask")}
          </Button>
        </div>
      </Block>

      <ExportStatusSheet run={exportRun} />
      <OverlayConfirm
        body={t("oversight.pricing.accept.body", {
          amount: money(q.firstYearMinor),
          reference: q.reference,
        })}
        confirmLabel={t("oversight.pricing.accept")}
        isOpen={confirming}
        isPending={accept.isPending}
        title={t("oversight.pricing.accept.title")}
        onCancel={() => setConfirming(false)}
        onConfirm={() =>
          accept.mutate(
            {},
            {
              intentKey: acceptKey,
              onSuccess: () => {
                setConfirming(false);
                notify.success(t("oversight.pricing.accept.done"));
              },
              onError: (error) => {
                setConfirming(false);
                fail(error);
              },
            },
          )
        }
      />
    </SettingsPage>
  );
}

export function PlanSection({ session }: { session: OversightSession }) {
  const plan = usePlan();
  return (
    <QueryState query={plan} rows={10}>
      {(data) => <PlanBody plan={data} session={session} />}
    </QueryState>
  );
}
