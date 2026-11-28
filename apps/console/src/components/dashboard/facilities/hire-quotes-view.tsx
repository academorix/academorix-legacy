import { EmptyState } from "@/components/platform/empty-state";
import { notify } from "@/components/platform/notify";
import { SummaryTable } from "@/components/platform/summary-table";
import type {
  HireExtraView,
  HireQuoteDraft,
  HireQuoteLineView,
  HireQuoteMove,
  HireQuoteView,
  HireTermsView,
} from "@academorix/api";
import {
  useCreateHireQuote,
  useEffectiveSettings,
  useHireExtras,
  useHireQuote,
  useHireQuotes,
  useHireTerms,
  useReplaceHireQuote,
  useSetHireQuoteStatus,
} from "@academorix/api/react";
import {
  currencyExponent,
  parseMinorUnits,
  QUOTE_KINDS,
  type Id,
  type QuoteKind,
  type QuoteStatus,
} from "@academorix/domain";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import {
  CircleCheck,
  CircleExclamation,
  CircleInfo,
  CircleXmark,
  Clock,
  Plus,
  TrashBin,
} from "@gravity-ui/icons";
import { Button, Input, Label, TextField } from "@heroui/react";
import { useMemo, useState } from "react";

import { useT } from "@/lib/i18n";
import { useAcademyDefaults } from "@/lib/use-academy-defaults";
import { useNow } from "@/lib/use-now";

import { Pill } from "../commerce/kit";
import { ConfirmDialog } from "../crud/confirm-dialog";
import { formatInZone } from "../datetime";
import { DrawerFacts, DrawerSection, OverlaySheet, ResourceDrawer } from "../drawer";
import { PickSelect } from "../development/kit";
import { ErrorNote, RowsSkeleton } from "../ui";
import { formatSlot, isoToWall, minor, wallToIso } from "./kit";

/*
 * Facilities → Quotes (V20): the manager's list of hire, sponsorship, group-deal and other quotes, with
 * make, edit and send. Served by services/academy/facilities (hire-quotes.ts) through the generated hire
 * hooks; every endpoint is `facilities.manage` and the list holds only quotes the caller manages.
 *
 *   list     newest first, filtered by status and kind; a row opens the quote
 *   detail   lines and totals as the server computed them (integer minor units, never added up here),
 *            the hirer's contact (managers only; the reads are `sensitive`, never cached)
 *   send     a draft → sent (the hirer can open and accept it until it is no longer valid)
 *   edit     a sent or viewed quote is replaced by a new draft with a new number (`replaceHireQuote`);
 *            the old one is marked replaced and points at the new one
 *   decline / expire   the manager records the hirer's no, or closes a quote by hand
 * Writes carry the `version` the person saw; `aborted` means someone changed it first (the toast says reload).
 */

type Tone = "default" | "accent" | "success" | "warning" | "danger";

const STATUS_PILL: Record<
  QuoteStatus,
  { tone: Tone; icon: typeof Clock; label: AcademorixMessageKey }
> = {
  draft: { tone: "default", icon: CircleInfo, label: "console.facilities.quotes.status.draft" },
  sent: { tone: "accent", icon: Clock, label: "console.facilities.quotes.status.sent" },
  viewed: { tone: "warning", icon: Clock, label: "console.facilities.quotes.status.viewed" },
  accepted: {
    tone: "success",
    icon: CircleCheck,
    label: "console.facilities.quotes.status.accepted",
  },
  declined: {
    tone: "default",
    icon: CircleXmark,
    label: "console.facilities.quotes.status.declined",
  },
  expired: {
    tone: "default",
    icon: CircleExclamation,
    label: "console.facilities.quotes.status.expired",
  },
  replaced: {
    tone: "default",
    icon: CircleInfo,
    label: "console.facilities.quotes.status.replaced",
  },
};
const STATUSES = Object.keys(STATUS_PILL) as QuoteStatus[];

const KIND_LABEL: Record<QuoteKind, AcademorixMessageKey> = {
  hire: "console.facilities.quotes.kind.hire",
  sponsorship: "console.facilities.quotes.kind.sponsorship",
  group_deal: "console.facilities.quotes.kind.group_deal",
  other: "console.facilities.quotes.kind.other",
};

function QuoteStatusPill({ status }: { status: QuoteStatus }) {
  const t = useT();
  const { label, ...rest } = STATUS_PILL[status];
  return <Pill {...rest} label={t(label)} />;
}

const DAY_MS = 86_400_000;

/**
 * How many days ahead a new quote's "valid until" day sits: the academy's default validity
 * (`facilities.hire.quoteValidDefaultDays`, 7) cut to its ceiling (`facilities.hire.quoteValidMaxDays`, 90). The form closes
 * the quote at 23:59 on that day, so a default that reaches the ceiling steps back a day to stay inside it. The server checks
 * the date again; this only picks the starting value.
 */
function defaultValidDays(entries: readonly { key: string; value: unknown }[] | undefined): number {
  const num = (key: string, fallback: number) => {
    const v = entries?.find((e) => e.key === key)?.value;
    return typeof v === "number" && Number.isInteger(v) && v >= 1 ? v : fallback;
  };
  const ceiling = num("facilities.hire.quoteValidMaxDays", 90);
  const days = Math.min(num("facilities.hire.quoteValidDefaultDays", 7), ceiling);
  return days >= ceiling ? days - 1 : days;
}
const dayOf = (iso: string, zone: string) => isoToWall(iso, zone).slice(0, 10);
const timeOf = (iso: string, zone: string) => isoToWall(iso, zone).slice(11, 16);
const formatDay = (iso: string, zone: string) =>
  formatInZone(iso, zone, { day: "numeric", month: "short", year: "numeric" });
/** Minor units → the text a person edits ("449.50"): integer arithmetic, no float. */
function minorToText(amountMinor: number, currency: string): string {
  const exp = currencyExponent(currency);
  const base = 10 ** exp;
  const whole = Math.trunc(amountMinor / base);
  const frac = String(Math.abs(amountMinor % base)).padStart(exp, "0");
  return exp ? `${whole}.${frac}` : String(whole);
}
const percentOfBps = (bps: number) => `${bps / 100}%`;

// --- the list (a view of the Facilities page) ------------------------------------------------------

export function HireQuotesPanel() {
  const t = useT();
  const zone = useAcademyDefaults().timezone;
  const [status, setStatus] = useState<QuoteStatus | "all">("all");
  const [kind, setKind] = useState<QuoteKind | "all">("all");
  const q = useHireQuotes({
    ...(status === "all" ? {} : { status }),
    ...(kind === "all" ? {} : { kind }),
  });
  const terms = useHireTerms();
  const [openId, setOpenId] = useState<Id<"hireQuote"> | null>(null);
  const [making, setMaking] = useState(false);
  const spaceName = useSpaceNames(terms.data);
  const rows = q.data ?? [];
  const open = openId ? (rows.find((r) => r.id === openId) ?? null) : null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <PickSelect
          label={t("console.facilities.quotes.filterStatus")}
          options={[
            { id: "all", label: t("console.facilities.quotes.all") },
            ...STATUSES.map((s) => ({ id: s, label: t(STATUS_PILL[s].label) })),
          ]}
          value={status}
          onChange={(v) => setStatus(v as QuoteStatus | "all")}
        />
        <PickSelect
          label={t("console.facilities.quotes.filterKind")}
          options={[
            { id: "all", label: t("console.facilities.quotes.all") },
            ...QUOTE_KINDS.map((k) => ({ id: k, label: t(KIND_LABEL[k]) })),
          ]}
          value={kind}
          onChange={(v) => setKind(v as QuoteKind | "all")}
        />
        <Button className="ms-auto" variant="primary" onPress={() => setMaking(true)}>
          <Plus aria-hidden className="size-4" />
          {t("console.facilities.quotes.new")}
        </Button>
      </div>
      {q.isError ? (
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      ) : q.isPending ? (
        <RowsSkeleton />
      ) : !rows.length ? (
        <EmptyState
          pictogram="venue"
          title={t("console.facilities.quotes.empty")}
          why={t("console.facilities.quotes.emptyWhy")}
        />
      ) : (
        <SummaryTable
          caption={t("console.facilities.quotes.title")}
          columns={[
            {
              id: "number",
              header: t("console.facilities.quotes.col.number"),
              cell: (r) => (
                <Button
                  aria-label={t("console.facilities.quotes.openQuote", { number: r.number })}
                  className="px-0 font-semibold"
                  size="sm"
                  variant="ghost"
                  onPress={() => setOpenId(r.id)}
                >
                  {r.number}
                </Button>
              ),
            },
            {
              id: "hirer",
              header: t("console.facilities.quotes.col.hirer"),
              cell: (r) => (
                <span className="block min-w-0">
                  <span className="block truncate">
                    {r.hirerRemoved ? t("console.facilities.hirerRemoved") : r.hirerName}
                  </span>
                  {r.hirerOrganisation ? (
                    <span className="type-small text-muted">{r.hirerOrganisation}</span>
                  ) : null}
                </span>
              ),
            },
            {
              id: "what",
              header: t("console.facilities.quotes.col.what"),
              cell: (r) => (
                <span className="block min-w-0">
                  <span className="block">{t(KIND_LABEL[r.kind])}</span>
                  <span className="type-small text-muted">
                    {[
                      r.spaceId ? spaceName(r.spaceId) : null,
                      r.start && r.end ? formatSlot(r.start, r.end, zone) : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </span>
              ),
            },
            {
              id: "total",
              header: t("console.facilities.quotes.col.total"),
              align: "end",
              cell: (r) => (
                <span className="type-data">{minor(r.totals.totalMinor, r.currency)}</span>
              ),
            },
            {
              id: "valid",
              header: t("console.facilities.quotes.col.validUntil"),
              cell: (r) => <span className="type-small">{formatDay(r.validUntil, zone)}</span>,
            },
            {
              id: "status",
              header: t("console.facilities.quotes.col.status"),
              cell: (r) => <QuoteStatusPill status={r.status} />,
            },
          ]}
          getRowId={(r) => r.id}
          minWidth={820}
          rows={rows}
        />
      )}
      <OverlaySheet
        ariaLabel={
          open
            ? t("console.facilities.quotes.detailOf", { number: open.number })
            : t("console.facilities.quotes.title")
        }
        isOpen={openId !== null}
        size="lg"
        onOpenChange={(o) => !o && setOpenId(null)}
      >
        {openId ? (
          <QuoteDetail
            key={openId}
            fallback={open}
            quoteId={openId}
            spaceName={spaceName}
            onReplaced={(next) => setOpenId(next.id)}
          />
        ) : null}
      </OverlaySheet>
      <OverlaySheet
        ariaLabel={t("console.facilities.quotes.new")}
        isOpen={making}
        size="lg"
        onOpenChange={(o) => !o && setMaking(false)}
      >
        {making ? (
          <QuoteEditor
            terms={terms.data ?? []}
            onClose={() => setMaking(false)}
            onSaved={(made) => {
              setMaking(false);
              setOpenId(made.id);
            }}
          />
        ) : null}
      </OverlaySheet>
    </div>
  );
}

function useSpaceNames(terms: readonly HireTermsView[] | undefined) {
  return useMemo(() => {
    const byId = new Map((terms ?? []).map((s) => [s.spaceId as string, s.spaceName]));
    return (id: string) => byId.get(id) ?? "—";
  }, [terms]);
}

// --- one quote --------------------------------------------------------------------------------------

type Pending = { move: HireQuoteMove } | null;

function QuoteDetail({
  quoteId,
  fallback,
  spaceName,
  onReplaced,
}: {
  quoteId: Id<"hireQuote">;
  fallback: HireQuoteView | null;
  spaceName: (id: string) => string;
  onReplaced: (next: HireQuoteView) => void;
}) {
  const t = useT();
  const zone = useAcademyDefaults().timezone;
  const one = useHireQuote(quoteId);
  const extras = useHireExtras();
  const terms = useHireTerms();
  const move = useSetHireQuoteStatus();
  const [pending, setPending] = useState<Pending>(null);
  const [editing, setEditing] = useState(false);
  const quote = one.data ?? fallback;

  if (!quote)
    return one.isError ? (
      <ErrorNote error={one.error} onRetry={() => void one.refetch()} />
    ) : (
      <RowsSkeleton rows={4} />
    );

  if (editing)
    return (
      <QuoteEditor
        // a cleared hirer's placeholder never pre-fills the form: the manager types the new hirer
        replacing={quote.hirerRemoved ? { ...quote, hirerName: "", hirerEmail: "" } : quote}
        terms={terms.data ?? []}
        onClose={() => setEditing(false)}
        onSaved={(next) => {
          setEditing(false);
          onReplaced(next);
        }}
      />
    );

  const open = quote.status === "sent" || quote.status === "viewed";
  const confirm = async () => {
    if (!pending) return;
    try {
      await move.mutateAsync({ quoteId: quote.id, version: quote.version, to: pending.move });
    } catch (e) {
      notify.apiError(e);
      throw e;
    }
    notify.success(
      t(
        pending.move === "sent"
          ? "console.facilities.quotes.sentToast"
          : pending.move === "declined"
            ? "console.facilities.quotes.declinedToast"
            : "console.facilities.quotes.expiredToast",
        { number: quote.number },
      ),
    );
    void one.refetch();
  };

  return (
    <>
      <ResourceDrawer
        cancelLabel={t("console.rest.common.close")}
        meta={
          <div className="flex flex-wrap items-center gap-2">
            <QuoteStatusPill status={quote.status} />
            <span className="type-small text-muted">{t(KIND_LABEL[quote.kind])}</span>
          </div>
        }
        primary={
          quote.status === "draft"
            ? {
                label: t("console.facilities.quotes.send"),
                isPending: move.isPending,
                onPress: () => setPending({ move: "sent" }),
              }
            : open
              ? { label: t("console.facilities.quotes.edit"), onPress: () => setEditing(true) }
              : undefined
        }
        secondary={
          open
            ? [
                {
                  label: t("console.facilities.quotes.decline"),
                  variant: "secondary",
                  onPress: () => setPending({ move: "declined" }),
                },
                {
                  label: t("console.facilities.quotes.expire"),
                  variant: "ghost",
                  onPress: () => setPending({ move: "expired" }),
                },
              ]
            : undefined
        }
        subtitle={t("console.facilities.quotes.validUntilText", {
          date: formatDay(quote.validUntil, zone),
        })}
        title={quote.number}
      >
        <div className="space-y-5">
          {quote.needsApproval ? (
            <p className="type-small rounded-surface border border-separator bg-surface p-3">
              {t("console.facilities.quotes.needsApproval")}
            </p>
          ) : null}
          {quote.replacedBy ? (
            <p className="type-small text-muted">{t("console.facilities.quotes.replacedNote")}</p>
          ) : null}
          <DrawerFacts
            items={[
              {
                label: t("console.facilities.quotes.col.what"),
                value: quote.spaceId ? spaceName(quote.spaceId) : t(KIND_LABEL[quote.kind]),
              },
              {
                label: t("console.facilities.quotes.when"),
                value: quote.start && quote.end ? formatSlot(quote.start, quote.end, zone) : "—",
              },
            ]}
          />
          <DrawerSection title={t("console.facilities.quotes.lines")}>
            <SummaryTable
              caption={t("console.facilities.quotes.lines")}
              columns={[
                {
                  id: "item",
                  header: t("console.facilities.quotes.col.item"),
                  cell: (l: HireQuoteLineView) => (
                    <LineName
                      extras={extras.data}
                      line={l}
                      space={quote.spaceId}
                      spaceName={spaceName}
                    />
                  ),
                },
                {
                  id: "qty",
                  header: t("console.facilities.quotes.col.qty"),
                  align: "end",
                  cell: (l) => <span className="type-data">{l.quantity}</span>,
                },
                {
                  id: "unit",
                  header: t("console.facilities.quotes.col.unit"),
                  align: "end",
                  cell: (l) => (
                    <span className="type-data">{minor(l.unitMinor, quote.currency)}</span>
                  ),
                },
                {
                  id: "amount",
                  header: t("console.facilities.quotes.col.amount"),
                  align: "end",
                  cell: (l) => (
                    <span className="type-data">{minor(l.amountMinor, quote.currency)}</span>
                  ),
                },
              ]}
              getRowId={(l, i) => `${l.key}:${i}`}
              minWidth={520}
              rows={quote.lines}
              totals={[
                ...(quote.vatMode === "added"
                  ? [
                      {
                        id: "net",
                        label: t("console.facilities.quotes.totals.net"),
                        value: minor(quote.totals.netMinor, quote.currency),
                      },
                      {
                        id: "vat",
                        label: t("console.facilities.quotes.totals.vat", {
                          rate: percentOfBps(quote.vatRateBps),
                        }),
                        value: minor(quote.totals.vatMinor, quote.currency),
                      },
                    ]
                  : []),
                {
                  id: "total",
                  label: t("console.facilities.quotes.totals.total"),
                  value: minor(quote.totals.totalMinor, quote.currency),
                  tone: "strong" as const,
                },
                ...(quote.totals.depositMinor
                  ? [
                      {
                        id: "deposit",
                        label: t("console.facilities.quotes.totals.deposit"),
                        value: minor(quote.totals.depositMinor, quote.currency),
                      },
                    ]
                  : []),
                {
                  id: "due",
                  label: t("console.facilities.quotes.totals.dueNow"),
                  value: minor(quote.totals.dueNowMinor, quote.currency),
                  tone: "muted" as const,
                },
              ]}
            />
            <p className="type-small text-muted">
              {quote.vatMode === "included"
                ? t("console.facilities.quotes.vatIncluded", {
                    rate: percentOfBps(quote.vatRateBps),
                  })
                : t("console.facilities.quotes.vatAdded", { rate: percentOfBps(quote.vatRateBps) })}
            </p>
          </DrawerSection>
          <DrawerSection title={t("console.facilities.quotes.hirer")}>
            <DrawerFacts
              items={[
                {
                  label: t("console.facilities.quotes.name"),
                  value: quote.hirerRemoved
                    ? t("console.facilities.hirerRemoved")
                    : quote.hirerName,
                },
                {
                  label: t("console.facilities.quotes.organisationShort"),
                  value: quote.hirerOrganisation ?? "—",
                },
                {
                  label: t("console.facilities.quotes.email"),
                  value: quote.hirerRemoved ? "—" : quote.hirerEmail,
                },
                {
                  label: t("console.facilities.quotes.phoneShort"),
                  value: quote.hirerPhone ?? "—",
                },
                {
                  label: t("console.facilities.quotes.minors"),
                  value: quote.minorsTakePart
                    ? t("console.facilities.quotes.minorsYes")
                    : t("console.facilities.quotes.minorsNo"),
                  wide: true,
                },
              ]}
            />
          </DrawerSection>
        </div>
      </ResourceDrawer>
      <ConfirmDialog
        isOpen={pending !== null}
        spec={
          pending
            ? pending.move === "sent"
              ? {
                  title: t("console.facilities.quotes.sendTitle", { number: quote.number }),
                  body: t("console.facilities.quotes.sendBody", {
                    date: formatDay(quote.validUntil, zone),
                  }),
                  confirmLabel: t("console.facilities.quotes.send"),
                }
              : pending.move === "declined"
                ? {
                    title: t("console.facilities.quotes.declineTitle", { number: quote.number }),
                    body: t("console.facilities.quotes.declineBody"),
                    confirmLabel: t("console.facilities.quotes.decline"),
                    tone: "danger",
                  }
                : {
                    title: t("console.facilities.quotes.expireTitle", { number: quote.number }),
                    body: t("console.facilities.quotes.expireBody"),
                    confirmLabel: t("console.facilities.quotes.expire"),
                    tone: "danger",
                  }
            : null
        }
        onConfirm={confirm}
        onOpenChange={(o) => !o && setPending(null)}
      />
    </>
  );
}

/** "space.peak" / "space.off_peak" / "extra:<id>" / a free line's own name, in words. */
function LineName({
  line,
  extras,
  space,
  spaceName,
}: {
  line: HireQuoteLineView;
  extras: readonly HireExtraView[] | undefined;
  space: string | null;
  spaceName: (id: string) => string;
}) {
  const t = useT();
  if (line.name) return <span>{line.name}</span>;
  const where = space ? spaceName(space) : "—";
  if (line.key === "space.peak")
    return <span>{t("console.facilities.quotes.line.peak", { space: where })}</span>;
  if (line.key === "space.off_peak")
    return <span>{t("console.facilities.quotes.line.offPeak", { space: where })}</span>;
  if (line.key.startsWith("extra:")) {
    const extra = extras?.find((e) => e.id === line.key.slice(6));
    return <span>{extra ? extra.name : t("console.facilities.quotes.line.extraGone")}</span>;
  }
  return <span>{line.key}</span>;
}

// --- make or replace a quote ------------------------------------------------------------------------

interface FreeLineText {
  name: string;
  quantity: string;
  price: string;
}

function Field({
  label,
  value,
  onChange,
  type = "text",
  isRequired,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  type?: string;
  isRequired?: boolean;
}) {
  return (
    <TextField
      className="w-full"
      isRequired={isRequired}
      type={type}
      value={value}
      onChange={onChange}
    >
      <Label>{label}</Label>
      <Input className="w-full" />
    </TextField>
  );
}

/** The extras chosen on a replaced hire quote, read back from its lines (an hourly extra's count = quantity ÷ hours). */
function extrasOf(q: HireQuoteView, extras: readonly HireExtraView[]): Record<string, string> {
  const hours = q.start && q.end ? (Date.parse(q.end) - Date.parse(q.start)) / 3_600_000 : 1;
  const out: Record<string, string> = {};
  for (const l of q.lines) {
    if (!l.key.startsWith("extra:")) continue;
    const id = l.key.slice(6);
    const e = extras.find((x) => x.id === id);
    const count = e?.unit === "hour" && hours > 0 ? l.quantity / hours : l.quantity;
    out[id] = String(Math.max(1, Math.round(count)));
  }
  return out;
}

function QuoteEditor({
  replacing,
  terms,
  onClose,
  onSaved,
}: {
  /** A sent or viewed quote: saving makes a new draft that replaces it (same kind). */
  replacing?: HireQuoteView;
  terms: readonly HireTermsView[];
  onClose: () => void;
  onSaved: (q: HireQuoteView) => void;
}) {
  const t = useT();
  const defaults = useAcademyDefaults();
  const zone = defaults.timezone;
  const currency = replacing?.currency ?? defaults.currency;
  const openedAt = useNow();
  const extrasQ = useHireExtras();
  const create = useCreateHireQuote();
  const replace = useReplaceHireQuote();
  const r = replacing;

  const [kind, setKind] = useState<QuoteKind>(r?.kind ?? "hire");
  const [spaceId, setSpaceId] = useState<string | null>(r?.spaceId ?? null);
  const [date, setDate] = useState(r?.start ? dayOf(r.start, zone) : "");
  const [from, setFrom] = useState(r?.start ? timeOf(r.start, zone) : "18:00");
  const [to, setTo] = useState(r?.end ? timeOf(r.end, zone) : "19:00");
  // The day the hire ends: the start day until changed (an academy may allow hires past a day, VN-4).
  const [endDayPick, setEndDay] = useState<string | null>(
    r?.start && r.end && dayOf(r.end, zone) !== dayOf(r.start, zone) ? dayOf(r.end, zone) : null,
  );
  const endDay = endDayPick ?? date;
  const [chosen, setChosen] = useState<Record<string, string> | null>(null);
  const [lines, setLines] = useState<FreeLineText[]>(
    r && r.kind !== "hire"
      ? r.lines.map((l) => ({
          name: l.name ?? "",
          quantity: String(l.quantity),
          price: minorToText(l.unitMinor, currency),
        }))
      : [{ name: "", quantity: "1", price: "" }],
  );
  const [payPct, setPayPct] = useState(r ? String(r.payToConfirmBps / 100) : "50");
  // A new quote's date defaults to the academy's own validity (VN-4: 7 days unless it set another, never past its ceiling).
  const effective = useEffectiveSettings("user").data?.entries;
  const [validUntilPick, setValidUntil] = useState<string | null>(
    r ? dayOf(r.validUntil, zone) : null,
  );
  const validUntil =
    validUntilPick ??
    dayOf(new Date(openedAt + defaultValidDays(effective) * DAY_MS).toISOString(), zone);
  const [name, setName] = useState(r?.hirerName ?? "");
  const [org, setOrg] = useState(r?.hirerOrganisation ?? "");
  const [email, setEmail] = useState(r?.hirerEmail ?? "");
  const [phone, setPhone] = useState(r?.hirerPhone ?? "");
  const [minors, setMinors] = useState<boolean | null>(r ? r.minorsTakePart : null);

  const allExtras = extrasQ.data ?? [];
  // The chosen extras: what the person picked, else (replacing) what the old quote had.
  const picked = chosen ?? (r && r.kind === "hire" ? extrasOf(r, allExtras) : {});
  const offered = allExtras.filter(
    (e) => e.active && spaceId && (!e.spaceIds.length || e.spaceIds.some((s) => s === spaceId)),
  );
  const spaces = terms.map((s) => ({ id: s.spaceId as string, label: s.spaceName }));

  const parsedLines = lines.map((l) => ({
    name: l.name.trim(),
    quantity: Number(l.quantity),
    unitMinor: parseMinorUnits(l.price, currency),
  }));
  const linesOk =
    kind === "hire" ||
    (parsedLines.length > 0 &&
      parsedLines.every(
        (l) =>
          l.name.length > 0 &&
          l.name.length <= 80 &&
          Number.isFinite(l.quantity) &&
          l.quantity > 0 &&
          l.unitMinor !== null,
      ));
  const pct = Number(payPct);
  const pctOk = kind === "hire" || (Number.isFinite(pct) && pct >= 0 && pct <= 100);
  const hireOk = kind !== "hire" || (spaceId && date && endDay && from && to);
  const ready =
    !!hireOk &&
    linesOk &&
    pctOk &&
    !!validUntil &&
    name.trim().length > 0 &&
    email.trim().length > 0 &&
    minors !== null;

  const draft = (): HireQuoteDraft => ({
    kind,
    ...(spaceId ? { spaceId: spaceId as Id<"resource"> } : {}),
    ...(kind === "hire"
      ? {
          start: wallToIso(`${date}T${from}`, zone),
          end: wallToIso(`${endDay}T${to}`, zone),
          extras: Object.entries(picked)
            .filter(([id]) => offered.some((e) => e.id === id))
            .map(([extraId, count]) => ({
              extraId: extraId as Id<"hireExtra">,
              count: Math.max(1, Number.parseInt(count, 10) || 1),
            })),
        }
      : {
          lines: parsedLines.map((l) => ({
            name: l.name,
            quantity: l.quantity,
            unitMinor: l.unitMinor ?? 0,
          })),
          payToConfirmBps: Math.round(pct * 100),
        }),
    validUntil: wallToIso(`${validUntil}T23:59`, zone),
    hirerName: name.trim(),
    ...(org.trim() ? { hirerOrganisation: org.trim() } : {}),
    hirerEmail: email.trim(),
    ...(phone.trim() ? { hirerPhone: phone.trim() } : {}),
    minorsTakePart: minors === true,
  });

  const submit = async () => {
    if (!ready) return;
    try {
      const saved = r
        ? await replace.mutateAsync({ ...draft(), quoteId: r.id, version: r.version })
        : await create.mutateAsync(draft());
      notify.success(
        t(
          r ? "console.facilities.quotes.replacedToast" : "console.facilities.quotes.createdToast",
          { number: saved.number },
        ),
      );
      onSaved(saved);
    } catch (e) {
      notify.apiError(e);
    }
  };

  const toggleExtra = (id: string, on: boolean) => {
    const next = { ...picked };
    if (on) next[id] = next[id] ?? "1";
    else delete next[id];
    setChosen(next);
  };

  return (
    <ResourceDrawer
      cancelLabel={t("console.rest.common.close")}
      footerStart={
        !ready ? (
          <span className="type-small text-muted">{t("console.facilities.quotes.fillIn")}</span>
        ) : null
      }
      primary={{
        label: t("console.facilities.quotes.save"),
        isDisabled: !ready,
        isPending: create.isPending || replace.isPending,
        onPress: () => void submit(),
      }}
      subtitle={r ? t("console.facilities.quotes.editNote") : undefined}
      title={
        r
          ? t("console.facilities.quotes.editTitle", { number: r.number })
          : t("console.facilities.quotes.new")
      }
      onBack={r ? onClose : undefined}
    >
      <div className="space-y-5">
        {r ? null : (
          <div
            aria-label={t("console.facilities.quotes.filterKind")}
            className="flex flex-wrap gap-2"
            role="group"
          >
            {QUOTE_KINDS.map((k) => (
              <Button
                key={k}
                aria-pressed={kind === k}
                size="sm"
                variant={kind === k ? "primary" : "secondary"}
                onPress={() => setKind(k)}
              >
                {t(KIND_LABEL[k])}
              </Button>
            ))}
          </div>
        )}
        {kind === "hire" && !spaces.length ? (
          <p className="type-small text-muted">{t("console.facilities.quotes.noSpaces")}</p>
        ) : null}
        <div className="grid gap-3 sm:grid-cols-2">
          <PickSelect
            className="w-full"
            label={
              kind === "hire"
                ? t("console.facilities.quotes.space")
                : t("console.facilities.quotes.spaceOptional")
            }
            options={spaces}
            value={spaceId}
            onChange={(v) => {
              setSpaceId(v);
              setChosen({});
            }}
          />
          <Field
            isRequired
            label={t("console.facilities.quotes.validUntilField")}
            type="date"
            value={validUntil}
            onChange={setValidUntil}
          />
        </div>
        {kind === "hire" ? (
          <>
            <DrawerSection title={t("console.facilities.quotes.when")}>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Field
                  isRequired
                  label={t("console.facilities.quotes.date")}
                  type="date"
                  value={date}
                  onChange={setDate}
                />
                <Field
                  isRequired
                  label={t("console.facilities.quotes.from")}
                  type="time"
                  value={from}
                  onChange={setFrom}
                />
                <Field
                  isRequired
                  label={t("console.facilities.quotes.endDate")}
                  type="date"
                  value={endDay}
                  onChange={setEndDay}
                />
                <Field
                  isRequired
                  label={t("console.facilities.quotes.to")}
                  type="time"
                  value={to}
                  onChange={setTo}
                />
              </div>
            </DrawerSection>
            {offered.length ? (
              <DrawerSection title={t("console.facilities.quotes.extras")}>
                <ul className="space-y-2">
                  {offered.map((e) => {
                    const on = picked[e.id] !== undefined;
                    return (
                      <li key={e.id} className="flex flex-wrap items-end gap-3">
                        <Button
                          aria-pressed={on}
                          className="min-w-40 justify-start"
                          size="sm"
                          variant={on ? "primary" : "secondary"}
                          onPress={() => toggleExtra(e.id, !on)}
                        >
                          {e.name}
                        </Button>
                        <span className="type-small text-muted">
                          {t(
                            e.unit === "hour"
                              ? "console.facilities.quotes.perHour"
                              : "console.facilities.quotes.perBooking",
                            { price: minor(e.priceMinor, currency) },
                          )}
                        </span>
                        {on ? (
                          <div className="w-28">
                            <Field
                              label={t("console.facilities.quotes.extraCount", { name: e.name })}
                              type="number"
                              value={picked[e.id] ?? "1"}
                              onChange={(v) => setChosen({ ...picked, [e.id]: v })}
                            />
                          </div>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              </DrawerSection>
            ) : null}
            <p className="type-small text-muted">{t("console.facilities.quotes.pricedByServer")}</p>
          </>
        ) : (
          <>
            <DrawerSection
              action={
                <Button
                  size="sm"
                  variant="secondary"
                  onPress={() => setLines([...lines, { name: "", quantity: "1", price: "" }])}
                >
                  <Plus aria-hidden className="size-4" />
                  {t("console.facilities.quotes.addLine")}
                </Button>
              }
              title={t("console.facilities.quotes.lines")}
            >
              <ul className="space-y-3">
                {lines.map((l, i) => (
                  <li key={i} className="grid items-end gap-3 sm:grid-cols-[1fr_6rem_8rem_auto]">
                    <Field
                      isRequired
                      label={t("console.facilities.quotes.lineName")}
                      value={l.name}
                      onChange={(v) =>
                        setLines(lines.map((x, j) => (j === i ? { ...x, name: v } : x)))
                      }
                    />
                    <Field
                      isRequired
                      label={t("console.facilities.quotes.col.qty")}
                      type="number"
                      value={l.quantity}
                      onChange={(v) =>
                        setLines(lines.map((x, j) => (j === i ? { ...x, quantity: v } : x)))
                      }
                    />
                    <Field
                      isRequired
                      label={t("console.facilities.quotes.linePrice", { currency })}
                      value={l.price}
                      onChange={(v) =>
                        setLines(lines.map((x, j) => (j === i ? { ...x, price: v } : x)))
                      }
                    />
                    <Button
                      isIconOnly
                      aria-label={t("console.facilities.quotes.removeLine", { n: i + 1 })}
                      isDisabled={lines.length === 1}
                      size="sm"
                      variant="ghost"
                      onPress={() => setLines(lines.filter((_, j) => j !== i))}
                    >
                      <TrashBin aria-hidden className="size-4" />
                    </Button>
                  </li>
                ))}
              </ul>
            </DrawerSection>
            <div className="max-w-60">
              <Field
                label={t("console.facilities.quotes.payToConfirm")}
                type="number"
                value={payPct}
                onChange={setPayPct}
              />
            </div>
          </>
        )}
        <DrawerSection title={t("console.facilities.quotes.hirer")}>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              isRequired
              label={t("console.facilities.quotes.name")}
              value={name}
              onChange={setName}
            />
            <Field
              label={t("console.facilities.quotes.organisation")}
              value={org}
              onChange={setOrg}
            />
            <Field
              isRequired
              label={t("console.facilities.quotes.email")}
              type="email"
              value={email}
              onChange={setEmail}
            />
            <Field
              label={t("console.facilities.quotes.phone")}
              type="tel"
              value={phone}
              onChange={setPhone}
            />
          </div>
          <div
            aria-label={t("console.facilities.quotes.minors")}
            className="mt-3 space-y-2"
            role="group"
          >
            <p className="type-small">{t("console.facilities.quotes.minors")}</p>
            <div className="flex gap-2">
              {([true, false] as const).map((v) => (
                <Button
                  key={String(v)}
                  aria-pressed={minors === v}
                  size="sm"
                  variant={minors === v ? "primary" : "secondary"}
                  onPress={() => setMinors(v)}
                >
                  {v
                    ? t("console.facilities.quotes.minorsYes")
                    : t("console.facilities.quotes.minorsNo")}
                </Button>
              ))}
            </div>
            {minors ? (
              <p className="type-small text-muted">
                {t("console.facilities.quotes.needsApproval")}
              </p>
            ) : null}
          </div>
        </DrawerSection>
      </div>
    </ResourceDrawer>
  );
}
