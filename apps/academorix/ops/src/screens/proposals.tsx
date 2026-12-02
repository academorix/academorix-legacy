import {
  OPS_PROPOSAL_MOVES,
  OPS_PROPOSAL_NOTE_MAX,
  OPS_PROPOSAL_STATES,
  opsProposalTextProblem,
  type OpsProposal,
  type OpsProposalCharge,
  type OpsProposalState,
  type OpsProposalStatus,
} from "@academorix/api";
import {
  useCreateOperatorProposal,
  useMoveOperatorProposal,
  useOperatorLeads,
  useOperatorProposal,
  useOperatorProposals,
  useSupportSession,
} from "@academorix/api/react";
import {
  ACADEMY_PLAN_IDS,
  ACADEMY_PLANS,
  ADD_ON_IDS,
  ADD_ONS,
  CATALOGUE_CURRENCIES,
  type AcademyPlanId,
  type AddOnId,
  type CatalogueCurrency,
} from "@academorix/domain";
import { notify } from "@academorix/ui/web";
import { type DataGridColumn } from "@heroui-pro/react/data-grid";
import {
  Button,
  Description,
  FieldError,
  Label,
  Link,
  NumberField,
  TextArea,
  TextField,
  toast,
} from "@heroui/react";
import { useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router";

import { KpiTile, KpiTiles } from "@/components/kpi-tiles/kpi-tiles";
import { ListScreen } from "@/components/list-screen/list-screen";
import { OpsDialogFrame } from "@/components/ops-dialog/ops-dialog";
import { OpsGrid } from "@/components/ops-grid/ops-grid";
import { Picker } from "@/components/picker/picker";
import { ToneChip } from "@/components/tone-chip/tone-chip";
import {
  quoteText,
  wholeCount,
  type BillingPeriod,
  type Cadence,
} from "@/functions/calculator.function";
import { matchesText } from "@/functions/filter.function";
import { useI18n } from "@/components/i18n/i18n";
import { listJoin } from "@/functions/list-join.function";
import { addOnOptions, rateProposal, takesUnits } from "@/functions/proposal-rate";
import {
  composeReady,
  daysLeft,
  DEFAULT_VALID_DAYS,
  isOpen,
  moveChoices,
  noteToSend,
  PROPOSAL_CAPABILITY,
  proposalCounts,
  shownStatus,
  statusTone,
  VALID_DAY_CHOICES,
  validDaysOf,
  validUntilFor,
  type ShownStatus,
  type ValidDays,
} from "@/functions/proposals";
import {
  ActionError,
  Choice,
  Facts,
  LoadError,
  Loading,
  MultiChoice,
  PageHeader,
  RefreshAction,
  Section,
  StatusNote,
  SummaryTable,
  Trail,
} from "@/components/ui";

/*
 * Ops > Proposals (R1-32c, ACA-1015; board OpsProposal): what Academorix offers a lead academy.
 * Sales writes a proposal from the calculator's own quote (`lib/proposal-rate.ts` rates it exactly
 * as Ops > Calculator does), keeps it as a draft, sends it, then records the academy's answer or
 * withdraws it. The page shows the offer, the quote line by line, its history and the next step;
 * "Copy proposal" puts it on the clipboard as plain text to paste into an email.
 *
 * Every operator reads; the roster's `billing` writes and moves proposals (the controls are hidden
 * without it, the service refuses anyway). A proposal keeps the prices it was written with.
 * Accepting records the academy's yes and changes no plan: the plan is changed on the academy's
 * page. The note carries no personal data: the form flags an email address, a phone number or a
 * person's id before sending, and the server refuses them too.
 */

type Translate = ReturnType<typeof useI18n>["t"];
type Format = ReturnType<typeof useI18n>["format"];

const money = (format: Format, amountMinor: number, currency: string) =>
  format.money({ amountMinor, currency });

/** Why the note may not be sent (personal data), or null. */
function problemText(t: Translate, note: string): string | null {
  const p = opsProposalTextProblem(note);
  return p ? t(`ops.proposals.personal.${p}`) : null;
}

/** The catalogue's name for an add-on id, or `fallback` when the id is not in the catalogue. */
function addOnName(id: string | undefined, fallback: string): string {
  const known = ADD_ON_IDS.find((a) => a === id);
  return known ? ADD_ONS[known].name : fallback;
}

/** A quoted line in words: the calculator's own names for its lines. */
function itemLabel(t: Translate, key: string, billedPlan: AcademyPlanId): string {
  if (key === "plan")
    return t("ops.calculator.line.plan", { plan: ACADEMY_PLANS[billedPlan].name });
  if (key === "athletes") return t("ops.calculator.line.athletes");
  const [kind, id] = key.split(":");
  const name = addOnName(id, key);
  if (key.startsWith("setup:")) return t("ops.calculator.line.setup", { name });
  if (key.endsWith(":units")) return t("ops.calculator.line.units", { name });
  return kind === "add_on" ? name : key;
}

function cadenceLabel(t: Translate, c: Cadence, period: BillingPeriod): string {
  return c === "period"
    ? t(`ops.calculator.cadence.period.${period}`)
    : t(`ops.calculator.cadence.${c}`);
}

/** The totals rows of a quote, as the calculator shows them (empty kinds left out). */
function totalRows(
  t: Translate,
  format: Format,
  q: Pick<
    OpsProposal,
    "periodMinor" | "monthlyMinor" | "yearlyMinor" | "onceMinor" | "perYearMinor"
  >,
  period: BillingPeriod,
  currency: string,
): { label: string; value: string }[] {
  return [
    { label: t(`ops.calculator.total.${period}`), value: money(format, q.periodMinor, currency) },
    ...(q.monthlyMinor > 0
      ? [{ label: t("ops.calculator.total.usage"), value: money(format, q.monthlyMinor, currency) }]
      : []),
    ...(q.yearlyMinor > 0
      ? [{ label: t("ops.calculator.total.yearly"), value: money(format, q.yearlyMinor, currency) }]
      : []),
    { label: t("ops.calculator.perYear"), value: money(format, q.perYearMinor, currency) },
    ...(q.onceMinor > 0
      ? [{ label: t("ops.calculator.total.once"), value: money(format, q.onceMinor, currency) }]
      : []),
  ];
}

function StatusChip({ status }: { status: ShownStatus }) {
  const { t } = useI18n();
  return (
    <ToneChip
      className="whitespace-nowrap"
      label={t(`ops.proposals.status.${status}`)}
      tone={statusTone(status)}
    />
  );
}

function CountField({
  label,
  value,
  min,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  onChange: (v: number) => void;
}) {
  return (
    <NumberField
      className="w-full"
      minValue={min}
      value={value}
      onChange={(v) => onChange(wholeCount(v, min))}
    >
      <Label>{label}</Label>
      <NumberField.Group>
        <NumberField.DecrementButton />
        <NumberField.Input className="w-full" />
        <NumberField.IncrementButton />
      </NumberField.Group>
    </NumberField>
  );
}

/** The proposals grid's columns. Module-level: its cells are not components defined during render. */
function proposalColumns({
  t,
  format,
}: {
  t: Translate;
  format: Format;
}): DataGridColumn<OpsProposal>[] {
  return [
    {
      id: "academy",
      header: t("ops.proposals.col.academy"),
      isRowHeader: true,
      cell: (x) => (
        <Link className="font-medium" href={`/proposals/${x.id}`}>
          <span dir="auto">{x.academyName}</span>
        </Link>
      ),
    },
    {
      id: "plan",
      header: t("ops.proposals.col.plan"),
      cell: (x) =>
        t("ops.proposals.planPeriod", {
          plan: ACADEMY_PLANS[x.billedPlan].name,
          period: t(`ops.calculator.period.${x.period}`),
        }),
    },
    {
      id: "amount",
      header: t("ops.proposals.col.amount"),
      cell: (x) => <span className="tabular-nums">{money(format, x.periodMinor, x.currency)}</span>,
    },
    {
      id: "status",
      header: t("ops.proposals.col.status"),
      cell: (x) => <StatusChip status={shownStatus(x)} />,
    },
    {
      id: "validUntil",
      header: t("ops.proposals.col.validUntil"),
      cell: (x) => format.date(`${x.validUntil}T00:00:00Z`),
    },
    {
      id: "written",
      header: t("ops.proposals.col.written"),
      cell: (x) => (
        <span>
          {format.date(x.createdAt)} · {x.createdByName}
        </span>
      ),
    },
  ];
}

export function ProposalsScreen() {
  const { t, format } = useI18n();
  const navigate = useNavigate();
  const [state, setState] = useState<OpsProposalState>("open");
  const [search, setSearch] = useState("");
  const [composing, setComposing] = useState(false);
  const q = useOperatorProposals(state === "all" ? {} : { state });
  const all = useOperatorProposals({});
  const caps = useSupportSession().data?.capabilities ?? [];
  const mayWrite = caps.includes(PROPOSAL_CAPABILITY);
  const items = q.data?.items ?? [];
  const shown = items.filter((x) =>
    matchesText(search, x.academyName, x.createdByName, ACADEMY_PLANS[x.billedPlan].name),
  );
  const counts = proposalCounts(all.data?.items ?? []);
  const countState = all.isPending ? "loading" : all.isError ? "error" : "ready";

  return (
    <ListScreen
      actions={
        mayWrite ? (
          <Button size="sm" variant="primary" onPress={() => setComposing(true)}>
            {t("ops.proposals.new")}
          </Button>
        ) : null
      }
      after={
        <ComposeDialog
          isOpen={composing}
          onClose={() => setComposing(false)}
          onSaved={(p) => {
            setComposing(false);
            void navigate(`/proposals/${p.id}`);
          }}
        />
      }
      description={t("ops.desc.proposals")}
      emptyText={state === "open" ? t("ops.proposals.emptyOpen") : t("ops.proposals.empty")}
      filters={
        <Choice
          label={t("ops.proposals.col.status")}
          options={OPS_PROPOSAL_STATES.map((s) => ({
            id: s,
            label: t(`ops.proposals.state.${s}`),
          }))}
          value={state}
          onChange={setState}
        />
      }
      isEmpty={shown.length === 0}
      kpis={
        <KpiTiles label={t("ops.proposals.counts")}>
          <KpiTile
            label={t("ops.proposals.kpi.drafts")}
            state={countState}
            value={format.number(counts.drafts)}
          />
          <KpiTile
            label={t("ops.proposals.kpi.awaiting")}
            state={countState}
            value={format.number(counts.awaiting)}
          />
          <KpiTile
            label={t("ops.proposals.kpi.accepted30d")}
            state={countState}
            value={format.number(counts.accepted30d)}
          />
        </KpiTiles>
      }
      notice={
        <StatusNote
          body={t("ops.proposals.notice.body")}
          status="default"
          title={t("ops.proposals.notice.title")}
        />
      }
      query={q}
      search={{ label: t("ops.proposals.search"), value: search, onChange: setSearch }}
      title={t("ops.nav.proposals")}
    >
      <OpsGrid<OpsProposal>
        aria-label={t("ops.nav.proposals")}
        columns={proposalColumns({ t, format })}
        contentClassName="min-w-[860px]"
        data={shown}
        getRowId={(x) => x.id}
      />
    </ListScreen>
  );
}

/** Write a proposal: the lead academy, the calculator's terms, how long it stands and a note. */
function ComposeDialog({
  isOpen: open,
  onClose,
  onSaved,
}: {
  isOpen: boolean;
  onClose: () => void;
  onSaved: (p: OpsProposal) => void;
}) {
  const { t, format } = useI18n();
  const create = useCreateOperatorProposal();
  const leads = useOperatorLeads();
  const [tenantId, setTenantId] = useState<string | null>(null);
  const [currency, setCurrency] = useState<CatalogueCurrency>("AED");
  const [plan, setPlan] = useState<AcademyPlanId>("pro");
  const [period, setPeriod] = useState<BillingPeriod>("month");
  const [athletes, setAthletes] = useState(0);
  const [academies, setAcademies] = useState(1);
  const [branches, setBranches] = useState(1);
  const [staffLogins, setStaffLogins] = useState(1);
  const [held, setHeld] = useState<AddOnId[]>([]);
  const [units, setUnits] = useState<Partial<Record<AddOnId, number>>>({});
  const [validDays, setValidDays] = useState<ValidDays>(DEFAULT_VALID_DAYS);
  const [note, setNote] = useState("");
  const [now] = useState(() => new Date());

  const options = useMemo(() => addOnOptions(plan), [plan]);
  const rated = useMemo(
    () =>
      rateProposal(
        { currency, plan, period, athletes, academies, branches, staffLogins, held, units },
        now,
      ),
    [currency, plan, period, athletes, academies, branches, staffLogins, held, units, now],
  );
  const leadOptions = (leads.data ?? []).map((l) => ({
    id: l.tenantId,
    label: l.name,
    textValue: l.slug,
  }));
  const problem = problemText(t, note);
  const ready =
    composeReady({
      tenantId,
      chargeCount: rated.quote.charges.length,
      note,
      noteMax: OPS_PROPOSAL_NOTE_MAX,
    }) && !problem;

  const reset = () => {
    setTenantId(null);
    setHeld([]);
    setUnits({});
    setNote("");
    setValidDays(DEFAULT_VALID_DAYS);
    create.reset();
  };
  const close = () => {
    reset();
    onClose();
  };

  const charges: OpsProposalCharge[] = rated.quote.charges.map((c) => ({
    key: c.key,
    cadence: c.cadence,
    amountMinor: c.amountMinor,
  }));
  const validUntil = validUntilFor(validDays, now.getTime());

  return (
    <OpsDialogFrame
      canConfirm={ready}
      cancelLabel={t("ops.tenants.cancel")}
      confirmLabel={t("ops.proposals.saveDraft")}
      isOpen={open}
      isPending={create.isPending}
      maxWidth="sm:max-w-[720px]"
      title={t("ops.proposals.newTitle")}
      onClose={close}
      onConfirm={() => {
        if (!ready || !tenantId) return;
        const sendNote = noteToSend(note);
        create.mutate(
          {
            tenantId,
            plan,
            billedPlan: rated.billedPlan,
            period,
            currency,
            athletes,
            academies,
            branches,
            staffLogins,
            addOns: rated.addOns,
            priceBookVersion: rated.priceBookVersion,
            charges,
            validUntil,
            ...(sendNote ? { note: sendNote } : {}),
          },
          {
            onSuccess: (p) => {
              toast.success(t("ops.proposals.saved"));
              reset();
              onSaved(p);
            },
          },
        );
      }}
    >
      <p className="text-sm text-muted">{t("ops.proposals.newBody")}</p>
      <Picker
        description={
          leads.isSuccess && leadOptions.length === 0 ? t("ops.proposals.noLeads") : undefined
        }
        isDisabled={!leads.isSuccess}
        isRequired
        label={t("ops.proposals.academy")}
        options={leadOptions}
        value={tenantId}
        onChange={setTenantId}
      />
      <div className="grid gap-3 sm:grid-cols-3">
        <Choice
          label={t("ops.calculator.currency")}
          options={CATALOGUE_CURRENCIES.map((c) => ({ id: c, label: c }))}
          value={currency}
          onChange={setCurrency}
        />
        <Choice
          label={t("ops.calculator.plan")}
          options={ACADEMY_PLAN_IDS.map((id) => ({ id, label: ACADEMY_PLANS[id].name }))}
          value={plan}
          onChange={setPlan}
        />
        <Choice
          label={t("ops.calculator.period")}
          options={[
            { id: "month" as const, label: t("ops.calculator.period.month") },
            { id: "year" as const, label: t("ops.calculator.period.year") },
          ]}
          value={period}
          onChange={setPeriod}
        />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <CountField
          label={t("ops.calculator.athletes")}
          min={0}
          value={athletes}
          onChange={setAthletes}
        />
        <CountField
          label={t("ops.calculator.academies")}
          min={1}
          value={academies}
          onChange={setAcademies}
        />
        <CountField
          label={t("ops.calculator.branches")}
          min={1}
          value={branches}
          onChange={setBranches}
        />
        <CountField
          label={t("ops.calculator.staffLogins")}
          min={1}
          value={staffLogins}
          onChange={setStaffLogins}
        />
      </div>
      {options.length > 0 ? (
        <MultiChoice
          label={t("ops.calculator.addOns")}
          options={options.map((id) => ({ id, label: ADD_ONS[id].name }))}
          value={held.filter((id) => options.includes(id))}
          onChange={setHeld}
        />
      ) : null}
      {held
        .filter((id) => options.includes(id) && takesUnits(plan, id))
        .map((id) => (
          <CountField
            key={id}
            label={t("ops.calculator.units", { name: ADD_ONS[id].name })}
            min={0}
            value={units[id] ?? 0}
            onChange={(v) => setUnits((prev) => ({ ...prev, [id]: v }))}
          />
        ))}
      <Choice
        label={t("ops.proposals.validFor")}
        options={VALID_DAY_CHOICES.map((d) => ({
          id: String(d),
          label: t("ops.proposals.days", { count: format.number(d) }),
        }))}
        value={String(validDays)}
        onChange={(v) => {
          const days = validDaysOf(v);
          if (days !== null) setValidDays(days);
        }}
      />
      <p className="text-xs text-muted">
        {t("ops.proposals.validUntilNote", { date: format.date(`${validUntil}T00:00:00Z`) })}
      </p>
      <Section title={t("ops.proposals.quote")}>
        {rated.billedPlan !== plan ? (
          <StatusNote
            body={t("ops.calculator.bestPriceBody", {
              plan: ACADEMY_PLANS[rated.billedPlan].name,
              own: ACADEMY_PLANS[plan].name,
            })}
            status="accent"
            title={t("ops.calculator.bestPrice", { plan: ACADEMY_PLANS[rated.billedPlan].name })}
          />
        ) : null}
        {rated.quote.charges.length === 0 ? (
          <StatusNote status="warning" title={t("ops.proposals.noQuote")} />
        ) : (
          <Facts single items={totalRows(t, format, rated.quote, period, currency)} />
        )}
      </Section>
      <TextField isInvalid={!!problem} name="note" value={note} onChange={setNote}>
        <Label>{t("ops.proposals.note")}</Label>
        <TextArea dir="auto" maxLength={OPS_PROPOSAL_NOTE_MAX} rows={3} />
        <Description>{t("ops.proposals.privacyHint")}</Description>
        <FieldError>{problem}</FieldError>
      </TextField>
      <ActionError error={create.error} />
    </OpsDialogFrame>
  );
}

export function ProposalDetailScreen() {
  const { t, format, locale } = useI18n();
  const { id = "" } = useParams();
  const q = useOperatorProposal(id);
  const caps = useSupportSession().data?.capabilities ?? [];
  const mayWrite = caps.includes(PROPOSAL_CAPABILITY);
  if (q.isPending) return <Loading />;
  if (q.isError) return <LoadError onRetry={() => void q.refetch()} />;
  const { proposal: p, events } = q.data;
  const shown = shownStatus(p);
  const left = daysLeft(p.validUntil);
  const planName = ACADEMY_PLANS[p.billedPlan].name;
  const totals = totalRows(t, format, p, p.period, p.currency);
  const addOnNames = p.addOns.map((a) =>
    a.units > 0
      ? t("ops.proposals.addOnUnits", {
          name: addOnName(a.id, a.id),
          units: format.number(a.units),
        })
      : addOnName(a.id, a.id),
  );

  async function copyProposal() {
    const text = quoteText({
      heading: t("ops.proposals.copyHeading", {
        academy: p.academyName,
        plan: planName,
        period: t(`ops.calculator.period.${p.period}`),
        currency: p.currency,
      }),
      usage: t("ops.calculator.copyUsage", {
        athletes: format.number(p.athletes),
        academies: format.number(p.academies),
        branches: format.number(p.branches),
        staff: format.number(p.staffLogins),
      }),
      rows: p.charges.map((c) => ({
        label: itemLabel(t, c.key, p.billedPlan),
        detail: cadenceLabel(t, c.cadence, p.period),
        value: money(format, c.amountMinor, p.currency),
      })),
      totals,
      footnotes: [
        t("ops.proposals.copyValid", { date: format.date(`${p.validUntil}T00:00:00Z`) }),
        ...(p.note ? [p.note] : []),
        t("ops.calculator.copyFootnote"),
      ],
    });
    try {
      await navigator.clipboard.writeText(text);
      notify.success(t("ops.proposals.copied"));
    } catch {
      notify.danger(t("ops.calculator.copyFailed"));
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        actions={
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" onPress={() => void copyProposal()}>
              {t("ops.proposals.copy")}
            </Button>
            <RefreshAction isPending={q.isFetching} onRefresh={() => void q.refetch()} />
          </div>
        }
        description={t("ops.desc.proposalDetail")}
        title={p.academyName}
      >
        <div className="flex flex-wrap items-center gap-2">
          <StatusChip status={shown} />
          <span className="text-sm text-muted">
            {t("ops.proposals.planPeriod", {
              plan: planName,
              period: t(`ops.calculator.period.${p.period}`),
            })}
          </span>
        </div>
      </PageHeader>
      {shown === "expired" ? (
        <StatusNote
          body={t("ops.proposals.expiredBody")}
          status="warning"
          title={t("ops.proposals.expiredTitle")}
        />
      ) : null}
      <div className="grid gap-4 lg:grid-cols-2">
        <Section title={t("ops.proposals.offer")}>
          <Facts
            items={[
              {
                label: t("ops.proposals.academy"),
                value: (
                  <Link href={`/tenants/${p.tenantId}`}>
                    <span dir="auto">{p.academyName}</span>
                  </Link>
                ),
              },
              {
                label: t("ops.calculator.plan"),
                value:
                  p.plan === p.billedPlan
                    ? planName
                    : t("ops.calculator.bestPrice", { plan: planName }),
              },
              { label: t("ops.calculator.period"), value: t(`ops.calculator.period.${p.period}`) },
              { label: t("ops.calculator.currency"), value: p.currency },
              { label: t("ops.calculator.athletes"), value: format.number(p.athletes) },
              { label: t("ops.calculator.academies"), value: format.number(p.academies) },
              { label: t("ops.calculator.branches"), value: format.number(p.branches) },
              { label: t("ops.calculator.staffLogins"), value: format.number(p.staffLogins) },
              {
                label: t("ops.calculator.addOns"),
                value: addOnNames.length ? listJoin(addOnNames, locale) : t("ops.proposals.none"),
              },
              {
                label: t("ops.proposals.col.validUntil"),
                value: `${format.date(`${p.validUntil}T00:00:00Z`)} · ${
                  left >= 0
                    ? t("ops.proposals.daysLeft", { count: format.number(left) })
                    : t("ops.proposals.pastDue")
                }`,
              },
              { label: t("ops.proposals.priceBook"), value: p.priceBookVersion },
              {
                label: t("ops.proposals.writtenBy"),
                value: `${p.createdByName} · ${format.dateTime(p.createdAt)}`,
              },
              {
                label: t("ops.proposals.sentAt"),
                value: p.sentAt ? format.dateTime(p.sentAt) : t("ops.proposals.notYet"),
              },
              ...(p.closedAt
                ? [{ label: t("ops.proposals.closedAt"), value: format.dateTime(p.closedAt) }]
                : []),
            ]}
          />
          {p.note ? (
            <div className="space-y-1">
              <p className="text-sm font-medium">{t("ops.proposals.note")}</p>
              <p className="whitespace-pre-wrap text-sm" dir="auto">
                {p.note}
              </p>
            </div>
          ) : null}
        </Section>
        <Section title={t("ops.proposals.quote")}>
          <SummaryTable
            caption={t("ops.proposals.quote")}
            columns={[
              {
                id: "item",
                header: t("ops.calculator.col.item"),
                cell: (c: OpsProposalCharge) => itemLabel(t, c.key, p.billedPlan),
              },
              {
                id: "cadence",
                header: t("ops.calculator.col.charged"),
                cell: (c: OpsProposalCharge) => cadenceLabel(t, c.cadence, p.period),
              },
              {
                id: "amount",
                header: t("ops.calculator.col.amount"),
                align: "end",
                cell: (c: OpsProposalCharge) => money(format, c.amountMinor, p.currency),
              },
            ]}
            getRowId={(c: OpsProposalCharge) => c.key}
            minWidth={420}
            rows={[...p.charges]}
          />
          <Facts
            single
            items={totals.map((row, index) => ({
              label: row.label,
              value:
                index === 0 ? (
                  <span className="font-heading text-lg font-bold">{row.value}</span>
                ) : (
                  row.value
                ),
            }))}
          />
          <p className="text-xs text-muted">{t("ops.proposals.keptPrices")}</p>
        </Section>
      </div>
      <Section title={t("ops.proposals.history")}>
        <Trail
          getKey={(e) => e.id}
          items={[...events].reverse()}
          label={t("ops.proposals.history")}
          render={(e) => (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <StatusChip status={e.status} />
                <span className="text-xs text-muted">
                  {e.byName} · {format.dateTime(e.at)}
                </span>
              </div>
              {e.note ? (
                <p className="whitespace-pre-wrap" dir="auto">
                  {e.note}
                </p>
              ) : null}
            </>
          )}
          tone={(e) =>
            e.status === "accepted" ? "success" : e.status === "declined" ? "danger" : "default"
          }
        />
      </Section>
      {!isOpen(p) ? (
        <StatusNote status="default" title={t("ops.proposals.closedNote")} />
      ) : mayWrite ? (
        <NextStep proposal={p} />
      ) : (
        <StatusNote status="default" title={t("ops.proposals.needsRole")} />
      )}
    </div>
  );
}

type MoveTo = Exclude<OpsProposalStatus, "draft">;

/** The next step: send a draft, record the academy's answer, or withdraw it; an optional note. */
function NextStep({ proposal }: { proposal: OpsProposal }) {
  const { t } = useI18n();
  const move = useMoveOperatorProposal();
  // A move never goes back to a draft.
  const choices = moveChoices(proposal, OPS_PROPOSAL_MOVES).filter(
    (s): s is MoveTo => s !== "draft",
  );
  const [status, setStatus] = useState<MoveTo | null>(choices[0] ?? null);
  const [note, setNote] = useState("");
  const chosen = status && choices.includes(status) ? status : (choices[0] ?? null);
  const problem = problemText(t, note);
  const ready = !!chosen && note.trim().length <= OPS_PROPOSAL_NOTE_MAX && !problem;
  if (!chosen) return null;

  const send = () => {
    if (!ready) return;
    const sendNote = noteToSend(note);
    move.mutate(
      { id: proposal.id, status: chosen, ...(sendNote ? { note: sendNote } : {}) },
      {
        onSuccess: () => {
          toast.success(t(`ops.proposals.moved.${chosen}`));
          setNote("");
          setStatus(null);
        },
      },
    );
  };

  return (
    <Section title={t("ops.proposals.nextStep")}>
      <Choice
        label={t("ops.proposals.move")}
        options={choices.map((s) => ({ id: s, label: t(`ops.proposals.moveTo.${s}`) }))}
        value={chosen}
        onChange={setStatus}
      />
      <p className="text-xs text-muted">{t(`ops.proposals.moveHint.${chosen}`)}</p>
      {chosen === "accepted" ? (
        <StatusNote
          body={t("ops.proposals.acceptBody")}
          status="accent"
          title={t("ops.proposals.acceptTitle")}
        />
      ) : null}
      <TextField isInvalid={!!problem} name="move-note" value={note} onChange={setNote}>
        <Label>{t("ops.proposals.moveNote")}</Label>
        <TextArea dir="auto" maxLength={OPS_PROPOSAL_NOTE_MAX} rows={3} />
        <Description>{t("ops.proposals.privacyHint")}</Description>
        <FieldError>{problem}</FieldError>
      </TextField>
      <ActionError error={move.error} />
      <div className="flex flex-wrap gap-2">
        <Button
          isDisabled={!ready}
          isPending={move.isPending}
          variant={chosen === "withdrawn" || chosen === "declined" ? "danger" : "primary"}
          onPress={send}
        >
          {t(`ops.proposals.moveTo.${chosen}`)}
        </Button>
        {chosen === "accepted" ? (
          <Link href={`/tenants/${proposal.tenantId}`}>{t("ops.proposals.openAcademy")}</Link>
        ) : null}
      </div>
    </Section>
  );
}
