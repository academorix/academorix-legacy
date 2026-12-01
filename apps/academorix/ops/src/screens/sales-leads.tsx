import type { OperatorSalesLead, SalesLeadStage } from "@academorix/api";
import {
  useCreateSalesLead,
  useDeleteSalesLead,
  useInviteSalesLead,
  useOperatorFoundingPlaces,
  useOperatorSalesLeads,
  useUpdateSalesLead,
} from "@academorix/api/react";
import {
  ACADEMY_PLAN_IDS,
  ACADEMY_PLANS,
  FOUNDING_OFFER_KEYS,
  isAcademyPlanId,
} from "@academorix/domain";
import { type DataGridColumn } from "@heroui-pro/react/data-grid";
import { Plus } from "@gravity-ui/icons";
import { Button, Card, Description, FieldError, Input, Label, TextField } from "@heroui/react";
import { useId, useState, type ReactNode } from "react";

import { DetailDrawer } from "@/components/detail-drawer/detail-drawer";
import { KpiTile, KpiTiles } from "@/components/kpi-tiles/kpi-tiles";
import { ListScreen } from "@/components/list-screen/list-screen";
import { OpsDialogFrame } from "@/components/ops-dialog/ops-dialog";
import { OpsGrid } from "@/components/ops-grid/ops-grid";
import { Picker } from "@/components/picker/picker";
import { ToneChip, type ChipTone } from "@/components/tone-chip/tone-chip";
import { grantableKeys, placesLine } from "@/functions/founding-offer.function";
import { useI18n } from "@/components/i18n/i18n";
import {
  EMAIL_LANGUAGES,
  EXPIRY_DAYS,
  EXPIRY_DEFAULT,
  type EmailLanguage,
  type ExpiryDays,
} from "@/functions/invites.function";
import { LEADS_VIEWS, parseLeadsView, type LeadsView } from "@/functions/pipeline.function";
import {
  ageDays,
  EMPTY_LEAD_FORM,
  formOf,
  invitationWord,
  isLeadSource,
  isManualStage,
  LEAD_SOURCES,
  leadChanges,
  leadFormProblem,
  leadInput,
  MANUAL_STAGES,
  matchesLead,
  recentInvitations,
  salesBoardColumns,
  salesFigures,
  sendRefusal,
  type InvitationWord,
  type LeadForm,
  type LeadFormProblem,
} from "@/functions/sales-leads";
import { ActionError, Choice, Facts } from "@/components/ui";

import { Issued } from "./invites";

/*
 * Leads and invitations: the sales board (ACA-2636, boards `OpsLeads` and `OpsPipeline`). A lead is
 * a school or club the sales team talks to before an academy exists, on five columns: New,
 * Contacted, Demo booked, Invited and Signed up. An operator adds a lead, edits it, moves it between
 * the first three stages and sends the invitation from the lead drawer; Invited and Signed up come
 * from that invitation (the server's answer, never a client guess). The contact is personal data of
 * someone who is not a member: shown here only, never in the URL, a log or analytics.
 */

const VIEW_KEY = "academorix.ops.sales.view";

/** The wall clock, read only in press handlers (as on the dashboard): never during render. */
const clock = () => Date.now();

function readView(): LeadsView {
  try {
    return parseLeadsView(globalThis.localStorage?.getItem(VIEW_KEY));
  } catch {
    return "board";
  }
}

function saveView(view: LeadsView) {
  try {
    globalThis.localStorage?.setItem(VIEW_KEY, view);
  } catch {
    /* storage blocked: the choice lasts for this visit only */
  }
}

const STAGE_TONE: Record<SalesLeadStage, ChipTone> = {
  new: "default",
  contacted: "accent",
  demo_booked: "accent",
  invited: "warning",
  signed_up: "success",
};

const WORD_TONE: Record<InvitationWord, ChipTone> = {
  sent: "accent",
  accepted: "success",
  expired: "warning",
  revoked: "danger",
};

/** The country's name in the operator's language, with the code; the code alone if unknown. */
function countryName(code: string | null, locale: string): string {
  if (!code) return "—";
  try {
    const name = new Intl.DisplayNames([locale], { type: "region" }).of(code);
    return name && name !== code ? name : code;
  } catch {
    return code;
  }
}

type I18n = ReturnType<typeof useI18n>;

function sizeLine(l: OperatorSalesLead, t: I18n["t"]): string | null {
  if (l.athletes === null && l.branches === null) return null;
  const parts: string[] = [];
  if (l.athletes !== null) parts.push(t("ops.sales.size.athletes", { count: l.athletes }));
  if (l.branches !== null) parts.push(t("ops.sales.size.branches", { count: l.branches }));
  return parts.join(", ");
}

/** The list view's columns (module level: the cells are not components defined during render). */
function salesColumns(
  { t, format, locale }: Pick<I18n, "t" | "format" | "locale">,
  open: (l: OperatorSalesLead) => void,
): DataGridColumn<OperatorSalesLead>[] {
  return [
    {
      id: "academy",
      header: t("ops.sales.col.academy"),
      isRowHeader: true,
      cell: (l) => (
        <Button
          aria-label={t("ops.sales.openOf", { name: l.academyName })}
          className="h-auto min-w-0 p-0 font-medium text-link hover:underline"
          variant="ghost"
          onPress={() => open(l)}
        >
          <span dir="auto">{l.academyName}</span>
        </Button>
      ),
    },
    {
      id: "stage",
      header: t("ops.leads.col.stage"),
      cell: (l) => <ToneChip label={t(`ops.sales.stage.${l.stage}`)} tone={STAGE_TONE[l.stage]} />,
    },
    {
      id: "contact",
      header: t("ops.sales.contact"),
      cell: (l) => <span dir="auto">{l.contactName ?? "—"}</span>,
    },
    { id: "source", header: t("ops.sales.source"), cell: (l) => t(`ops.sales.source.${l.source}`) },
    {
      id: "country",
      header: t("ops.tenants.col.country"),
      cell: (l) => countryName(l.country, locale),
    },
    {
      id: "athletes",
      header: t("ops.tenants.col.athletes"),
      align: "end",
      cellClassName: "tabular-nums",
      cell: (l) => (l.athletes === null ? "—" : format.number(l.athletes)),
    },
    {
      id: "age",
      header: t("ops.sales.age"),
      align: "end",
      cellClassName: "tabular-nums",
      cell: (l) => t("ops.sales.days", { count: ageDays(l.createdAt) }),
    },
  ];
}

export function SalesLeads({ section }: { section: ReactNode }) {
  const i18n = useI18n();
  const { t, format } = i18n;
  const q = useOperatorSalesLeads();
  const places = useOperatorFoundingPlaces().data ?? null;
  const [search, setSearch] = useState("");
  const [view, setView] = useState<LeadsView>(readView);
  const [openId, setOpenId] = useState<string | null>(null);
  // When the drawer opened (set in the press handler, not during render): the expiry preview's "now".
  const [openedAt, setOpenedAt] = useState(0);
  const [adding, setAdding] = useState(false);

  const leads = q.data ?? [];
  const shown = leads.filter((l) => matchesLead(search, l));
  const figures = salesFigures(leads);
  const opened = openId ? (leads.find((l) => l.id === openId) ?? null) : null;
  const open = (l: OperatorSalesLead) => {
    setOpenedAt(clock());
    setOpenId(l.id);
  };

  return (
    <ListScreen
      actions={
        <Button size="sm" variant="primary" onPress={() => setAdding(true)}>
          <Plus aria-hidden className="size-4" />
          {t("ops.sales.add")}
        </Button>
      }
      after={
        <>
          <LeadDrawer
            all={leads}
            lead={opened}
            openedAt={openedAt}
            places={places}
            onClose={() => setOpenId(null)}
          />
          {adding ? <LeadFormDialog lead={null} onClose={() => setAdding(false)} /> : null}
        </>
      }
      beforeToolbar={
        <div className="flex flex-wrap items-end gap-4">
          {section}
          <Choice<LeadsView>
            label={t("ops.leads.view")}
            options={LEADS_VIEWS.map((v) => ({ id: v, label: t(`ops.leads.view.${v}`) }))}
            value={view}
            onChange={(next) => {
              setView(next);
              saveView(next);
            }}
          />
        </div>
      }
      description={
        places
          ? t("ops.sales.subtitleOffer", {
              open: figures.open,
              used: places.used,
              total: places.total,
            })
          : t("ops.sales.subtitle", { open: figures.open })
      }
      emptyText={t(leads.length === 0 ? "ops.sales.empty" : "ops.sales.emptySearch")}
      isEmpty={shown.length === 0}
      kpis={
        <KpiTiles>
          <KpiTile label={t("ops.sales.kpi.open")} value={format.number(figures.open)} />
          <KpiTile
            label={t("ops.sales.kpi.demoRequests")}
            value={format.number(figures.demoRequests)}
          />
          <KpiTile
            label={t("ops.sales.stage.demo_booked")}
            value={format.number(figures.demoBooked)}
          />
          <KpiTile label={t("ops.sales.stage.invited")} value={format.number(figures.invited)} />
        </KpiTiles>
      }
      query={q}
      search={{ label: t("ops.sales.search"), value: search, onChange: setSearch }}
      title={t("ops.leads.title")}
    >
      {view === "board" ? (
        <SalesBoard leads={shown} onOpen={open} />
      ) : (
        <OpsGrid<OperatorSalesLead>
          aria-label={t("ops.leads.title")}
          columns={salesColumns(i18n, open)}
          contentClassName="min-w-[860px]"
          data={shown}
          getRowId={(l) => l.id}
        />
      )}
    </ListScreen>
  );
}

/** Five columns; below a wide screen they scroll sideways inside the board, never the page. */
function SalesBoard({
  leads,
  onOpen,
}: {
  leads: readonly OperatorSalesLead[];
  onOpen: (l: OperatorSalesLead) => void;
}) {
  const { t } = useI18n();
  return (
    <div
      aria-label={t("ops.sales.board.label")}
      className="-mx-4 overflow-x-auto px-4 pb-2 2xl:mx-0 2xl:overflow-visible 2xl:px-0"
      role="region"
    >
      <div className="grid snap-x snap-mandatory auto-cols-[minmax(15rem,85%)] grid-flow-col gap-4 sm:auto-cols-[minmax(15rem,1fr)] 2xl:grid-flow-row 2xl:grid-cols-5">
        {salesBoardColumns(leads).map((col) => (
          <BoardColumn key={col.stage} leads={col.leads} stage={col.stage} onOpen={onOpen} />
        ))}
      </div>
    </div>
  );
}

function BoardColumn({
  stage,
  leads,
  onOpen,
}: {
  stage: SalesLeadStage;
  leads: readonly OperatorSalesLead[];
  onOpen: (l: OperatorSalesLead) => void;
}) {
  const { t, format } = useI18n();
  const headingId = useId();
  return (
    <section
      aria-labelledby={headingId}
      className="flex min-w-0 snap-start flex-col gap-3 rounded-surface bg-surface-secondary p-3"
    >
      <header className="flex items-center justify-between gap-2 px-1">
        <h2 className="font-heading text-sm font-semibold" id={headingId}>
          {t(`ops.sales.stage.${stage}`)}
        </h2>
        <span className="rounded-full bg-surface px-2 text-xs tabular-nums text-muted">
          {format.number(leads.length)}
        </span>
      </header>
      {leads.length === 0 ? (
        <p className="px-1 py-4 text-center text-sm text-muted">{t("ops.leads.board.empty")}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {leads.map((l) => (
            <li key={l.id}>
              <LeadCard lead={l} onOpen={onOpen} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function LeadCard({
  lead,
  onOpen,
}: {
  lead: OperatorSalesLead;
  onOpen: (l: OperatorSalesLead) => void;
}) {
  const { t, locale } = useI18n();
  const size = sizeLine(lead, t);
  return (
    <Card className="gap-1 p-3">
      <Button
        aria-label={t("ops.sales.openOf", { name: lead.academyName })}
        className="h-auto min-w-0 justify-start p-0 text-start font-medium text-link hover:underline"
        variant="ghost"
        onPress={() => onOpen(lead)}
      >
        <span dir="auto">{lead.academyName}</span>
      </Button>
      {lead.contactName ? (
        <p className="text-sm" dir="auto">
          {lead.contactName}
        </p>
      ) : null}
      {size ? <p className="text-xs text-muted">{size}</p> : null}
      <p className="text-xs text-muted">{t(`ops.sales.source.${lead.source}`)}</p>
      <div className="flex items-center justify-between gap-2 pt-1 text-xs text-muted">
        <span>{countryName(lead.country, locale)}</span>
        <span className="tabular-nums">
          {t("ops.sales.days", { count: ageDays(lead.createdAt) })}
        </span>
      </div>
    </Card>
  );
}

type Places = NonNullable<ReturnType<typeof useOperatorFoundingPlaces>["data"]>;

function LeadDrawer({
  lead,
  all,
  places,
  openedAt,
  onClose,
}: {
  lead: OperatorSalesLead | null;
  all: readonly OperatorSalesLead[];
  places: Places | null;
  /** When the drawer opened (ms): the "Expires on" preview counts from it. */
  openedAt: number;
  onClose: () => void;
}) {
  const { t, format, locale } = useI18n();
  const update = useUpdateSalesLead();
  const remove = useDeleteSalesLead();
  const invite = useInviteSalesLead();
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [ttlDays, setTtlDays] = useState<ExpiryDays>(EXPIRY_DEFAULT);
  const [language, setLanguage] = useState<EmailLanguage>(
    locale === "ar" || locale === "ru" ? locale : "en",
  );
  const [offer, setOffer] = useState("");
  const sendId = useId();
  const recentId = useId();

  const close = () => {
    // Leaving the drawer drops the invite answer (and its code) from memory.
    invite.reset();
    update.reset();
    onClose();
  };

  if (!lead)
    return (
      <DetailDrawer isOpen={false} title="" onClose={close}>
        {null}
      </DetailDrawer>
    );

  const refusal = sendRefusal(lead);
  const line = placesLine(places);
  const offerPicked = places?.full ? "" : offer;
  const recent = recentInvitations(all);
  const planName = (id: string | null) =>
    id === null ? "—" : isAcademyPlanId(id) ? ACADEMY_PLANS[id].name : id;
  const offerLabel = (key: string) =>
    places
      ? t(
          places.monthlyPriceMinor === 0
            ? "ops.invites.offer.label"
            : "ops.invites.offer.labelPaid",
          {
            plan: planName(places.plan),
            months: places.freeMonths,
          },
        )
      : key;
  const contact = [lead.contactName, lead.contactRole].filter(Boolean).join(", ");
  const expiresOn = new Date(openedAt + ttlDays * 86_400_000);

  return (
    <>
      <DetailDrawer
        wide
        eyebrow={t(`ops.sales.stage.${lead.stage}`)}
        footer={
          invite.data ? null : (
            <>
              <Button size="sm" variant="secondary" onPress={close}>
                {t("ops.sales.cancel")}
              </Button>
              {refusal === null ? (
                <Button
                  isPending={invite.isPending}
                  size="sm"
                  variant="primary"
                  onPress={() =>
                    invite.mutate({
                      id: lead.id,
                      ttlDays,
                      language,
                      ...(offerPicked ? { offer: offerPicked } : {}),
                    })
                  }
                >
                  {t("ops.sales.send")}
                </Button>
              ) : null}
            </>
          )
        }
        isOpen
        title={lead.academyName}
        onClose={close}
      >
        {invite.data ? (
          <Issued
            code={invite.data.code}
            emailSent={invite.data.emailSent}
            invite={invite.data.invite}
            onDone={() => invite.reset()}
          />
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <ToneChip label={t(`ops.sales.stage.${lead.stage}`)} tone={STAGE_TONE[lead.stage]} />
              <Button size="sm" variant="secondary" onPress={() => setEditing(true)}>
                {t("ops.sales.edit")}
              </Button>
              <Button size="sm" variant="danger-soft" onPress={() => setDeleting(true)}>
                {t("ops.sales.delete")}
              </Button>
            </div>
            <Facts
              single
              items={[
                { label: t("ops.sales.contact"), value: <span dir="auto">{contact || "—"}</span> },
                {
                  label: t("ops.invites.email"),
                  value: <span dir="ltr">{lead.email ?? "—"}</span>,
                },
                { label: t("ops.sales.phone"), value: <span dir="ltr">{lead.phone ?? "—"}</span> },
                { label: t("ops.sales.size"), value: sizeLine(lead, t) ?? "—" },
                { label: t("ops.tenants.col.country"), value: countryName(lead.country, locale) },
                { label: t("ops.sales.source"), value: t(`ops.sales.source.${lead.source}`) },
                {
                  label: t("ops.sales.demo"),
                  value: lead.demoAt ? format.dateTime(lead.demoAt) : "—",
                },
                { label: t("ops.sales.plan"), value: planName(lead.plan) },
                { label: t("ops.sales.added"), value: format.date(lead.createdAt) },
              ]}
            />
            {isManualStage(lead.stage) ||
            (lead.stage === "invited" && lead.invitation?.status !== "open") ? (
              <Picker
                label={t("ops.sales.moveTo")}
                options={MANUAL_STAGES.map((s) => ({ id: s, label: t(`ops.sales.stage.${s}`) }))}
                value={isManualStage(lead.stage) ? lead.stage : null}
                onChange={(v) => {
                  if (v !== null && isManualStage(v) && v !== lead.stage)
                    update.mutate({ id: lead.id, stage: v });
                }}
              />
            ) : (
              <p className="text-xs text-muted">{t("ops.sales.stageFromInvitation")}</p>
            )}
            <ActionError error={update.error} />

            <section aria-labelledby={sendId} className="space-y-3 border-t border-separator pt-4">
              <h3 className="type-caption text-muted uppercase" id={sendId}>
                {t("ops.sales.sendTitle")}
              </h3>
              {refusal === null ? (
                <>
                  <p className="text-sm">{t("ops.sales.sendTo", { email: lead.email ?? "" })}</p>
                  <Choice
                    label={t("ops.invites.offer")}
                    options={[
                      { id: "", label: t("ops.invites.offer.none") },
                      ...grantableKeys(FOUNDING_OFFER_KEYS, places).map((k) => ({
                        id: k,
                        label: offerLabel(k),
                      })),
                    ]}
                    value={offerPicked}
                    onChange={setOffer}
                  />
                  {line ? (
                    <p
                      className={`text-sm ${line.key === "ops.offer.placesFull" ? "text-warning" : "text-muted"}`}
                      role="status"
                    >
                      {t(line.key, { used: line.used, total: line.total })}
                    </p>
                  ) : null}
                  <Picker
                    isRequired
                    description={t("ops.sales.expiresOn", { date: format.date(expiresOn) })}
                    label={t("ops.invites.expiry")}
                    options={EXPIRY_DAYS.map((d) => ({
                      id: String(d),
                      label: t("ops.invites.expiryDays", { count: d }),
                    }))}
                    value={String(ttlDays)}
                    onChange={(v) => {
                      const d = EXPIRY_DAYS.find((x) => String(x) === v);
                      if (d !== undefined) setTtlDays(d);
                    }}
                  />
                  <Picker
                    isRequired
                    label={t("ops.invites.language")}
                    options={EMAIL_LANGUAGES.map((l) => ({
                      id: l,
                      label: t(`ops.invites.language.${l}`),
                    }))}
                    value={language}
                    onChange={(v) => {
                      const l = EMAIL_LANGUAGES.find((x) => x === v);
                      if (l !== undefined) setLanguage(l);
                    }}
                  />
                  <p className="text-xs text-muted">{t("ops.sales.sendHint")}</p>
                </>
              ) : (
                <p className="text-sm text-muted" role="status">
                  {t(`ops.sales.refusal.${refusal}`)}
                </p>
              )}
              <ActionError error={invite.error} />
            </section>

            {recent.length > 0 ? (
              <section
                aria-labelledby={recentId}
                className="space-y-2 border-t border-separator pt-4"
              >
                <h3 className="type-caption text-muted uppercase" id={recentId}>
                  {t("ops.sales.recent")}
                </h3>
                <ul className="space-y-2">
                  {recent.map((r) => {
                    const word = invitationWord(r.invitation?.status ?? null);
                    return (
                      <li key={r.id} className="flex items-center justify-between gap-3 text-sm">
                        <span dir="auto">{r.academyName}</span>
                        <ToneChip
                          label={t(`ops.sales.invitation.${word}`)}
                          tone={WORD_TONE[word]}
                        />
                      </li>
                    );
                  })}
                </ul>
              </section>
            ) : null}
          </>
        )}
      </DetailDrawer>
      {editing ? <LeadFormDialog lead={lead} onClose={() => setEditing(false)} /> : null}
      <OpsDialogFrame
        danger
        canConfirm
        cancelLabel={t("ops.sales.cancel")}
        confirmLabel={t("ops.sales.delete")}
        isOpen={deleting}
        isPending={remove.isPending}
        title={t("ops.sales.deleteTitle", { name: lead.academyName })}
        onClose={() => setDeleting(false)}
        onConfirm={() =>
          remove.mutate(lead.id, {
            onSuccess: () => {
              setDeleting(false);
              close();
            },
          })
        }
      >
        <p className="text-sm">{t("ops.sales.deleteBody")}</p>
        <ActionError error={remove.error} />
      </OpsDialogFrame>
    </>
  );
}

const PROBLEM_KEY = {
  academyName: "ops.sales.problem.academyName",
  email: "ops.invites.emailInvalid",
  phone: "ops.sales.problem.phone",
  country: "ops.subs.review.countryInvalid",
  athletes: "ops.sales.problem.count",
  branches: "ops.sales.problem.count",
  demoAt: "ops.sales.problem.demoAt",
} as const satisfies Record<LeadFormProblem, string>;

/** Add a lead (`lead` null) or edit one; an edit sends only what changed. */
function LeadFormDialog({
  lead,
  onClose,
}: {
  lead: OperatorSalesLead | null;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const create = useCreateSalesLead();
  const update = useUpdateSalesLead();
  const [form, setForm] = useState<LeadForm>(lead ? formOf(lead) : EMPTY_LEAD_FORM);
  const [tried, setTried] = useState(false);
  const problem = leadFormProblem(form);
  const bad = (p: LeadFormProblem) => tried && problem === p;
  const set =
    <K extends keyof LeadForm>(key: K) =>
    (value: LeadForm[K]) =>
      setForm((f) => ({ ...f, [key]: value }));
  const pending = create.isPending || update.isPending;

  const text = (
    key: "academyName" | "contactName" | "contactRole" | "email" | "phone",
    label: string,
    opts: {
      required?: boolean;
      ltr?: boolean;
      type?: string;
      max?: number;
      problem?: LeadFormProblem;
    } = {},
  ) => (
    <TextField
      isInvalid={opts.problem ? bad(opts.problem) : false}
      isRequired={opts.required}
      name={key}
      type={opts.type}
      value={form[key]}
      onChange={set(key)}
    >
      <Label>{label}</Label>
      <Input autoComplete="off" dir={opts.ltr ? "ltr" : "auto"} maxLength={opts.max} />
      {opts.problem ? <FieldError>{t(PROBLEM_KEY[opts.problem])}</FieldError> : null}
    </TextField>
  );

  return (
    <OpsDialogFrame
      canConfirm={!pending}
      cancelLabel={t("ops.sales.cancel")}
      confirmLabel={t(lead ? "ops.sales.save" : "ops.sales.add")}
      isOpen
      isPending={pending}
      maxWidth="sm:max-w-[640px]"
      title={lead ? t("ops.sales.editTitle", { name: lead.academyName }) : t("ops.sales.addTitle")}
      onClose={onClose}
      onConfirm={() => {
        setTried(true);
        if (problem) return;
        if (lead) {
          const changes = leadChanges(lead, form);
          if (Object.keys(changes).length === 0) return onClose();
          update.mutate({ id: lead.id, ...changes }, { onSuccess: onClose });
        } else create.mutate(leadInput(form), { onSuccess: onClose });
      }}
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2">
          {text("academyName", t("ops.sales.col.academy"), {
            required: true,
            max: 120,
            problem: "academyName",
          })}
        </div>
        {text("contactName", t("ops.sales.contact"), { max: 120 })}
        {text("contactRole", t("ops.sales.role"), { max: 80 })}
        {text("email", t("ops.invites.email"), {
          ltr: true,
          type: "email",
          max: 254,
          problem: "email",
        })}
        {text("phone", t("ops.sales.phone"), { ltr: true, type: "tel", max: 32, problem: "phone" })}
        <TextField
          isInvalid={bad("country")}
          name="country"
          value={form.country}
          onChange={(v) => set("country")(v.toUpperCase())}
        >
          <Label>{t("ops.tenants.col.country")}</Label>
          <Input autoCapitalize="characters" dir="ltr" maxLength={2} placeholder="AE" />
          <Description>{t("ops.sales.countryHint")}</Description>
          <FieldError>{t(PROBLEM_KEY.country)}</FieldError>
        </TextField>
        <Picker
          label={t("ops.sales.source")}
          options={LEAD_SOURCES.map((s) => ({ id: s, label: t(`ops.sales.source.${s}`) }))}
          value={form.source}
          onChange={(v) => {
            if (v !== null && isLeadSource(v)) set("source")(v);
          }}
        />
        <TextField
          isInvalid={bad("athletes")}
          name="athletes"
          value={form.athletes}
          onChange={set("athletes")}
        >
          <Label>{t("ops.tenants.col.athletes")}</Label>
          <Input dir="ltr" inputMode="numeric" maxLength={6} />
          <FieldError>{t(PROBLEM_KEY.athletes)}</FieldError>
        </TextField>
        <TextField
          isInvalid={bad("branches")}
          name="branches"
          value={form.branches}
          onChange={set("branches")}
        >
          <Label>{t("ops.sales.branches")}</Label>
          <Input dir="ltr" inputMode="numeric" maxLength={4} />
          <FieldError>{t(PROBLEM_KEY.branches)}</FieldError>
        </TextField>
        <TextField
          isInvalid={bad("demoAt")}
          name="demoAt"
          type="datetime-local"
          value={form.demoAt}
          onChange={set("demoAt")}
        >
          <Label>{t("ops.sales.demo")}</Label>
          <Input dir="ltr" />
          <FieldError>{t(PROBLEM_KEY.demoAt)}</FieldError>
        </TextField>
        <Picker
          label={t("ops.sales.plan")}
          options={[
            { id: "", label: t("ops.sales.planNone") },
            ...ACADEMY_PLAN_IDS.map((p) => ({ id: p, label: ACADEMY_PLANS[p].name })),
          ]}
          value={form.plan}
          onChange={(v) => set("plan")(v ?? "")}
        />
      </div>
      <p className="text-xs text-muted">{t("ops.sales.privacy")}</p>
      <ActionError error={create.error ?? update.error} />
    </OpsDialogFrame>
  );
}
