import { PageState } from "@/components/platform/page-states";
import { EmptyState } from "@/components/platform/empty-state";
import { notify } from "@/components/platform/notify";
import { SummaryTable } from "@/components/platform/summary-table";
import type { FacilityBookingView, HireSeriesDraft, HireSeriesView } from "@academorix/api";
import {
  useAdminPayers,
  useCancelFacilityHireSeries,
  useCreateFacilityHireSeries,
  useFacilities,
  useFacilityHireSeries,
  useFacilityHireSeriesPreview,
  useSettleFacilityDeposit,
  useSkipFacilityHireOccurrence,
} from "@academorix/api/react";
import type { DayOfWeek, DepositStatus, Id } from "@academorix/domain";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import { Plus } from "@gravity-ui/icons";
import { Button, Checkbox, Chip, Input, Label, TextField } from "@heroui/react";
import { useDeferredValue, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router";

import { useT } from "@/components/i18n/i18n";
import { useAcademyDefaults } from "@/hooks/use-academy-defaults";

import { ResourceTable, useResource, type ResourceColumn } from "../crud";
import { DrawerFacts, DrawerSection, ResourceDrawer, RouteDrawer } from "../drawer";
import { PageShell } from "../layout";
import { ReasonDialog } from "../reason-dialog";
import { PickSelect } from "../development/kit";
import { DetailSkeleton, ErrorNote, RowsSkeleton } from "../ui";
import { DayChips } from "./facility-drawer";
import { formatSlot, isoToWall, minor, useIamCan } from "./kit";
import { useNow } from "@/hooks/use-now";

/*
 * /schedule/facility-hires — Recurring hires (row 2.34)
 *   /schedule/facility-hires            every recurring hire and its next dates
 *   /schedule/facility-hires/new        a weekly rule, checked date by date (drawer)
 *   /schedule/facility-hires/:seriesId  its dates (skip one), cancel the rest, settle the deposit
 * Each date is an ordinary booking checked by the same conflict engine; a priced space's
 * refundable deposit is taken once, with the first date, and released (refunded to the hirer's
 * wallet) or kept with a reason after the last date. The server says what the caller may do
 * (`canManage`, `deposit.canSettle`).
 */

const DEPOSIT_LABEL: Record<Exclude<DepositStatus, "none">, AcademorixMessageKey> = {
  pending: "console.facilities.hires.deposit.pending",
  held: "console.facilities.hires.deposit.held",
  released: "console.facilities.hires.deposit.released",
  kept: "console.facilities.hires.deposit.kept",
};

export function DepositChip({ status }: { status: Exclude<DepositStatus, "none"> }) {
  const t = useT();
  return (
    <Chip
      color={status === "held" ? "warning" : status === "kept" ? "danger" : "default"}
      size="sm"
      variant="soft"
    >
      <Chip.Label>{t(DEPOSIT_LABEL[status])}</Chip.Label>
    </Chip>
  );
}

/** Release or keep a held deposit (after the hire ended). The hirer sees a keep reason. */
export function DepositSettleDialog({
  booking,
  onClose,
}: {
  booking: FacilityBookingView;
  onClose: () => void;
}) {
  const t = useT();
  const settle = useSettleFacilityDeposit();
  const [decision, setDecision] = useState<"release" | "keep">("release");
  const d = booking.deposit;
  if (!d) return null;
  return (
    <ReasonDialog
      body={
        <div className="space-y-3">
          <p className="type-small">
            {t("console.facilities.hires.settleBody", {
              amount: minor(d.amountMinor, d.currency),
              title: booking.title,
            })}
          </p>
          <div
            className="flex gap-2"
            role="group"
            aria-label={t("console.facilities.hires.decision")}
          >
            {(["release", "keep"] as const).map((k) => (
              <Button
                key={k}
                aria-pressed={decision === k}
                size="sm"
                variant={decision === k ? "primary" : "secondary"}
                onPress={() => setDecision(k)}
              >
                {k === "release"
                  ? t("console.facilities.hires.release")
                  : t("console.facilities.hires.keep")}
              </Button>
            ))}
          </div>
        </div>
      }
      confirmLabel={
        decision === "release"
          ? t("console.facilities.hires.releaseConfirm")
          : t("console.facilities.hires.keepConfirm")
      }
      isOpen
      reasonHint={t("console.facilities.hires.reasonHint")}
      reasonLabel={t("console.facilities.hires.reason")}
      reasonRequired={decision === "keep"}
      title={t("console.facilities.hires.settleTitle")}
      tone={decision === "keep" ? "danger" : "default"}
      onConfirm={async (reason) => {
        try {
          await settle.mutateAsync({ bookingId: booking.id, decision, reason });
        } catch (e) {
          notify.apiError(e);
          throw e;
        }
        notify.success(
          decision === "release"
            ? t("console.facilities.hires.released")
            : t("console.facilities.hires.kept"),
        );
      }}
      onOpenChange={(o) => !o && onClose()}
    />
  );
}

/** The series' hirer as a person reads it: "hirer removed" once the retention job cleared the contact (ACA-749). */
function hirerOf(s: Pick<HireSeriesView, "customer">, t: ReturnType<typeof useT>): string {
  return s.customer.removed ? t("console.facilities.hirerRemoved") : s.customer.name;
}

// --- list ----------------------------------------------------------------------------------------

export function HireSeriesView() {
  const t = useT();
  const view = useIamCan("facilities.view");
  const book = useIamCan("facilities.book");
  const navigate = useNavigate();
  const q = useFacilityHireSeries();
  const resource = useResource<HireSeriesView>({
    noun: "recurring hire",
    plural: "recurring hires",
    module: "M11",
    list: q,
  });

  if (!view.can)
    return (
      <PageShell title={t("console.facilities.hires.title")} variant="list">
        <EmptyState
          title={t("console.rest.facilities.noAccess")}
          why={t("console.facilities.bookings.yourRoleCanTSee")}
        />
      </PageShell>
    );

  const columns: ResourceColumn<HireSeriesView>[] = [
    {
      id: "title",
      header: t("console.facilities.hires.col.hire"),
      isPrimary: true,
      value: (s) => s.title,
      cell: (s) => (
        <span className="block min-w-0">
          <span className="block truncate font-semibold">{s.title}</span>
          <span className="type-small text-muted">{hirerOf(s, t)}</span>
        </span>
      ),
    },
    {
      id: "space",
      header: t("console.rest.facilities.col.space"),
      card: "subtitle",
      value: (s) => s.label,
    },
    {
      id: "rule",
      header: t("console.facilities.hires.col.when"),
      value: (s) => `${s.rule.from}–${s.rule.to}`,
      cell: (s) => <RuleText s={s} />,
    },
    {
      id: "upcoming",
      header: t("console.facilities.hires.col.upcoming"),
      align: "end",
      value: (s) => s.upcoming,
    },
    {
      id: "total",
      header: t("console.facilities.hires.col.total"),
      align: "end",
      value: (s) => s.totalMinor,
      cell: (s) => <span className="type-data">{minor(s.totalMinor, s.currency)}</span>,
    },
    {
      id: "status",
      header: t("console.goals.fact.status"),
      card: "status",
      value: (s) => s.status,
      cell: (s) => (
        <Chip color={s.status === "active" ? "success" : "default"} size="sm" variant="soft">
          <Chip.Label>
            {s.status === "active"
              ? t("console.facilities.hires.active")
              : t("console.facilities.hires.cancelledStatus")}
          </Chip.Label>
        </Chip>
      ),
    },
  ];

  return (
    <PageShell
      actions={
        book.can ? (
          <Button onPress={() => void navigate("new")}>
            <Plus aria-hidden className="size-4" />
            {t("console.facilities.hires.new")}
          </Button>
        ) : null
      }
      description={t("console.facilities.hires.description")}
      title={t("console.facilities.hires.title")}
      variant="list"
    >
      <PageState
        error={q.error}
        isPending={q.isPending}
        label={t("console.facilities.hires.loading")}
        onRetry={() => void q.refetch()}
      >
        <ResourceTable
          ariaLabel={t("console.facilities.hires.title")}
          columns={columns}
          csvFilename="recurring-hires"
          empty={{
            title: t("console.facilities.hires.empty"),
            description: t("console.facilities.hires.emptyWhy"),
            pictogram: "venue",
          }}
          getRowId={(s) => s.id}
          resource={resource}
          // No selection (ACA-1221): a recurring hire is billed money, handled one at a time.
          selectable={false}
          onView={(s) => void navigate(s.id)}
        />
      </PageState>
    </PageShell>
  );
}

const WEEKDAY_KEY: Record<number, AcademorixMessageKey> = {
  0: "console.facilities.hires.day.0",
  1: "console.facilities.hires.day.1",
  2: "console.facilities.hires.day.2",
  3: "console.facilities.hires.day.3",
  4: "console.facilities.hires.day.4",
  5: "console.facilities.hires.day.5",
  6: "console.facilities.hires.day.6",
};

function RuleText({ s }: { s: Pick<HireSeriesView, "rule"> }) {
  const t = useT();
  const days = [...s.rule.weekdays].sort((a, b) => a - b).map((d) => t(WEEKDAY_KEY[d]!));
  return (
    <span className="type-small">
      {t("console.facilities.hires.ruleText", {
        days: days.join(", "),
        from: s.rule.from,
        to: s.rule.to,
        weeks: s.rule.everyWeeks,
      })}
    </span>
  );
}

// --- new recurring hire (drawer) -----------------------------------------------------------------

function Field({
  label,
  value,
  onChange,
  type = "text",
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  type?: string;
}) {
  return (
    <TextField className="w-full" type={type} value={value} onChange={onChange}>
      <Label>{label}</Label>
      <Input className="w-full" />
    </TextField>
  );
}

export function HireSeriesCreateRoute() {
  const openedAt = useNow();
  const t = useT();
  const navigate = useNavigate();
  const facilities = useFacilities();
  const payers = useAdminPayers();
  const create = useCreateFacilityHireSeries();
  const zone = useAcademyDefaults().timezone;
  const today = isoToWall(new Date(openedAt).toISOString(), zone).slice(0, 10);
  const [resourceId, setResourceId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [hirer, setHirer] = useState<"member" | "external">("member");
  const [userId, setUserId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [weekdays, setWeekdays] = useState<DayOfWeek[]>([2]);
  const [from, setFrom] = useState("18:00");
  const [to, setTo] = useState("19:30");
  const [firstDate, setFirstDate] = useState(today);
  const [lastDate, setLastDate] = useState(today);
  const [everyWeeks, setEveryWeeks] = useState("1");
  const [headcount, setHeadcount] = useState("10");
  const [skipClashes, setSkipClashes] = useState(true);
  const [ack, setAck] = useState(false);

  const spaces = useMemo(
    () =>
      (facilities.data?.facilities ?? []).map((f) => ({
        id: f.resource.id as string,
        label: f.depth >= 2 ? `${f.label} — ${f.branchName}` : f.label,
      })),
    [facilities.data],
  );
  const members = useMemo(
    () => (payers.data ?? []).map((p) => ({ id: p.userId as string, label: p.name })),
    [payers.data],
  );
  const draft: HireSeriesDraft | null =
    resourceId && title.trim() && weekdays.length && (hirer === "external" ? name.trim() : userId)
      ? {
          resourceId: resourceId as Id<"resource">,
          title: title.trim(),
          headcount: Number.parseInt(headcount, 10) || 0,
          customer:
            hirer === "member"
              ? { kind: "member", userId: userId as Id<"user"> }
              : { kind: "external", name: name.trim(), email: email || null, phone: phone || null },
          rule: {
            weekdays,
            from,
            to,
            firstDate,
            lastDate,
            everyWeeks: Number.parseInt(everyWeeks, 10) || 1,
          },
        }
      : null;
  const preview = useFacilityHireSeriesPreview(useDeferredValue(draft));
  const p = preview.data;
  const needsAck = !!p?.occurrences.some((o) => o.bookable && o.needsAcknowledgement);

  const submit = async () => {
    if (!draft) return;
    try {
      const s = await create.mutateAsync({ ...draft, skipClashes, acknowledgeWarnings: ack });
      notify.success(t("console.facilities.hires.created", { count: s.occurrences.length }));
      void navigate(`/schedule/facility-hires/${s.id}`);
    } catch (e) {
      notify.apiError(e);
    }
  };

  return (
    <RouteDrawer kind="hire-new" ariaLabel={t("console.facilities.hires.new")} size="lg">
      <ResourceDrawer
        cancelLabel={t("console.rest.common.close")}
        primary={{
          label: t("console.facilities.hires.book", { count: p?.bookable ?? 0 }),
          isPending: create.isPending,
          onPress: () => void submit(),
        }}
        title={t("console.facilities.hires.new")}
      >
        <div className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-2">
            <PickSelect
              className="w-full"
              label={t("console.rest.facilities.col.space")}
              options={spaces}
              value={resourceId}
              onChange={setResourceId}
            />
            <Field
              label={t("console.facilities.hires.titleField")}
              value={title}
              onChange={setTitle}
            />
            <Field
              label={t("console.facilities.hires.headcount")}
              type="number"
              value={headcount}
              onChange={setHeadcount}
            />
          </div>
          <DrawerSection title={t("console.facilities.hires.hirer")}>
            <div
              className="mb-3 flex gap-2"
              role="group"
              aria-label={t("console.facilities.hires.hirer")}
            >
              {(["member", "external"] as const).map((k) => (
                <Button
                  key={k}
                  aria-pressed={hirer === k}
                  size="sm"
                  variant={hirer === k ? "primary" : "secondary"}
                  onPress={() => setHirer(k)}
                >
                  {k === "member"
                    ? t("console.facilities.hires.member")
                    : t("console.facilities.hires.external")}
                </Button>
              ))}
            </div>
            {hirer === "member" ? (
              <PickSelect
                className="w-full"
                label={t("console.facilities.hires.member")}
                options={members}
                value={userId}
                onChange={setUserId}
              />
            ) : (
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label={t("console.facilities.hires.name")} value={name} onChange={setName} />
                <Field
                  label={t("console.facilities.hires.email")}
                  type="email"
                  value={email}
                  onChange={setEmail}
                />
                <Field
                  label={t("console.facilities.hires.phone")}
                  type="tel"
                  value={phone}
                  onChange={setPhone}
                />
              </div>
            )}
          </DrawerSection>
          <DrawerSection title={t("console.facilities.hires.repeat")}>
            <div className="space-y-3">
              <DayChips value={weekdays} onChange={setWeekdays} />
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <Field
                  label={t("console.facilities.hires.from")}
                  type="time"
                  value={from}
                  onChange={setFrom}
                />
                <Field
                  label={t("console.facilities.hires.to")}
                  type="time"
                  value={to}
                  onChange={setTo}
                />
                <Field
                  label={t("console.facilities.hires.everyWeeks")}
                  type="number"
                  value={everyWeeks}
                  onChange={setEveryWeeks}
                />
                <Field
                  label={t("console.facilities.hires.firstDate")}
                  type="date"
                  value={firstDate}
                  onChange={setFirstDate}
                />
                <Field
                  label={t("console.facilities.hires.lastDate")}
                  type="date"
                  value={lastDate}
                  onChange={setLastDate}
                />
              </div>
            </div>
          </DrawerSection>
          <DrawerSection title={t("console.facilities.hires.check")}>
            {!draft ? (
              <p className="type-small text-muted">{t("console.facilities.hires.fillIn")}</p>
            ) : preview.isError ? (
              <ErrorNote error={preview.error} onRetry={() => void preview.refetch()} />
            ) : !p ? (
              <RowsSkeleton rows={3} />
            ) : (
              <div className="space-y-3">
                <p className="type-small">
                  {t("console.facilities.hires.previewSummary", {
                    bookable: p.bookable,
                    clashes: p.clashes,
                    total: minor(p.totalMinor, p.currency),
                  })}
                  {p.depositMinor
                    ? ` · ${t("console.facilities.hires.depositOf", { amount: minor(p.depositMinor, p.currency) })}`
                    : ""}
                </p>
                <SummaryTable
                  caption={t("console.facilities.hires.check")}
                  columns={[
                    {
                      id: "when",
                      header: t("console.facilities.hires.col.when"),
                      cell: (o) => (
                        <span className="type-data">{formatSlot(o.start, o.end, p.timeZone)}</span>
                      ),
                    },
                    {
                      id: "state",
                      header: t("console.goals.fact.status"),
                      cell: (o) =>
                        o.bookable ? (
                          <span className="type-small">
                            {o.needsAcknowledgement
                              ? t("console.facilities.hires.warning", { reason: o.reason ?? "" })
                              : t("console.facilities.hires.free")}
                          </span>
                        ) : (
                          <span className="type-small text-danger">
                            {t("console.facilities.hires.clash", { reason: o.reason ?? "" })}
                          </span>
                        ),
                    },
                    {
                      id: "price",
                      header: t("console.facilities.hires.price"),
                      align: "end",
                      cell: (o) => (o.quoteMinor !== null ? minor(o.quoteMinor, p.currency) : "—"),
                    },
                  ]}
                  getRowId={(o) => o.date}
                  rows={p.occurrences}
                />
                {p.clashes > 0 ? (
                  <Checkbox isSelected={skipClashes} onChange={setSkipClashes}>
                    <Checkbox.Content>
                      <Checkbox.Control>
                        <Checkbox.Indicator />
                      </Checkbox.Control>
                      <span className="type-small">
                        {t("console.facilities.hires.skipClashes")}
                      </span>
                    </Checkbox.Content>
                  </Checkbox>
                ) : null}
                {needsAck ? (
                  <Checkbox isSelected={ack} onChange={setAck}>
                    <Checkbox.Content>
                      <Checkbox.Control>
                        <Checkbox.Indicator />
                      </Checkbox.Control>
                      <span className="type-small">
                        {t("console.facilities.bookings.bookAnyway")}
                      </span>
                    </Checkbox.Content>
                  </Checkbox>
                ) : null}
              </div>
            )}
          </DrawerSection>
        </div>
      </ResourceDrawer>
    </RouteDrawer>
  );
}

// --- detail (drawer) -----------------------------------------------------------------------------

export function HireSeriesDetailRoute() {
  const t = useT();
  const { seriesId } = useParams();
  const q = useFacilityHireSeries();
  const s = q.data?.find((x) => x.id === seriesId) ?? null;
  return (
    <RouteDrawer kind="hire" ariaLabel={t("console.facilities.hires.col.hire")} size="lg">
      {q.isError ? (
        <ResourceDrawer
          cancelLabel={t("console.rest.common.close")}
          title={t("console.facilities.hires.col.hire")}
        >
          <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
        </ResourceDrawer>
      ) : q.isPending ? (
        <ResourceDrawer
          cancelLabel={t("console.rest.common.close")}
          title={t("console.facilities.hires.col.hire")}
        >
          <DetailSkeleton rows={6} />
        </ResourceDrawer>
      ) : !s ? (
        <ResourceDrawer
          cancelLabel={t("console.rest.common.close")}
          title={t("console.facilities.hires.col.hire")}
        >
          <EmptyState title={t("console.facilities.hires.notFound")} />
        </ResourceDrawer>
      ) : (
        <SeriesBody s={s} />
      )}
    </RouteDrawer>
  );
}

function SeriesBody({ s }: { s: HireSeriesView }) {
  const openedAt = useNow();
  const t = useT();
  const skip = useSkipFacilityHireOccurrence();
  const cancel = useCancelFacilityHireSeries();
  const [skipping, setSkipping] = useState<FacilityBookingView | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [settling, setSettling] = useState<FacilityBookingView | null>(null);
  const now = openedAt;
  const withDeposit = s.occurrences.find((b) => b.deposit);

  return (
    <ResourceDrawer
      cancelLabel={t("console.rest.common.close")}
      secondary={
        s.canManage && s.status === "active" && s.upcoming > 0
          ? [
              {
                label: t("console.facilities.hires.cancelSeries"),
                variant: "danger-soft",
                onPress: () => setCancelling(true),
              },
            ]
          : undefined
      }
      subtitle={`${s.label} · ${hirerOf(s, t)}`}
      title={s.title}
    >
      <div className="space-y-6">
        <DrawerFacts
          items={[
            {
              label: t("console.facilities.hires.col.when"),
              value: <RuleText s={s} />,
              wide: true,
            },
            {
              label: t("console.facilities.hires.dates"),
              value: `${s.rule.firstDate} → ${s.rule.lastDate}`,
            },
            {
              label: t("console.facilities.hires.col.total"),
              value: minor(s.totalMinor, s.currency),
            },
            {
              label: t("console.facilities.hires.depositLabel"),
              value: withDeposit?.deposit ? (
                <span className="flex flex-wrap items-center gap-2">
                  {minor(withDeposit.deposit.amountMinor, withDeposit.deposit.currency)}
                  <DepositChip status={withDeposit.deposit.status} />
                  {withDeposit.deposit.canSettle ? (
                    <Button size="sm" variant="secondary" onPress={() => setSettling(withDeposit)}>
                      {t("console.facilities.hires.settle")}
                    </Button>
                  ) : null}
                </span>
              ) : (
                t("console.facilities.hires.noDeposit")
              ),
              wide: true,
            },
            ...(withDeposit?.deposit?.note
              ? [
                  {
                    label: t("console.facilities.hires.keptReason"),
                    value: withDeposit.deposit.note,
                    wide: true,
                  },
                ]
              : []),
            ...(s.skippedDates.length
              ? [
                  {
                    label: t("console.facilities.hires.leftOut"),
                    value: s.skippedDates.join(", "),
                    wide: true,
                  },
                ]
              : []),
          ]}
        />
        <DrawerSection title={t("console.facilities.hires.dates")}>
          <SummaryTable
            caption={t("console.facilities.hires.dates")}
            columns={[
              {
                id: "when",
                header: t("console.facilities.hires.col.when"),
                cell: (b) => (
                  <span className="type-data">{formatSlot(b.start, b.end, b.timeZone)}</span>
                ),
              },
              {
                id: "status",
                header: t("console.goals.fact.status"),
                cell: (b) =>
                  b.status === "cancelled"
                    ? t("console.facilities.hires.skipped", { reason: b.cancelReason ?? "" })
                    : b.status === "pending_payment"
                      ? t("console.facilities.hires.awaitingPayment")
                      : t("console.facilities.hires.booked"),
              },
              {
                id: "price",
                header: t("console.facilities.hires.price"),
                align: "end",
                cell: (b) => (b.quote ? minor(b.quote.totalMinor, b.quote.currency) : "—"),
              },
              {
                id: "skip",
                header: t("console.facilities.hires.col.actions"),
                cell: (b) =>
                  s.canManage && b.status !== "cancelled" && new Date(b.start).getTime() > now ? (
                    <Button
                      aria-label={t("console.facilities.hires.skipAria", {
                        when: formatSlot(b.start, b.end, b.timeZone),
                      })}
                      size="sm"
                      variant="tertiary"
                      onPress={() => setSkipping(b)}
                    >
                      {t("console.facilities.hires.skip")}
                    </Button>
                  ) : null,
              },
            ]}
            getRowId={(b) => b.id}
            rows={s.occurrences}
          />
        </DrawerSection>
      </div>
      <ReasonDialog
        confirmLabel={t("console.facilities.hires.skip")}
        isOpen={skipping !== null}
        reasonHint={t("console.facilities.bookings.hirerSeesReason")}
        title={
          skipping
            ? t("console.facilities.hires.skipTitle", {
                when: formatSlot(skipping.start, skipping.end, skipping.timeZone),
              })
            : ""
        }
        onConfirm={async (reason) => {
          if (!skipping) return;
          try {
            await skip.mutateAsync({ seriesId: s.id, bookingId: skipping.id, reason });
          } catch (e) {
            notify.apiError(e);
            throw e;
          }
          notify.success(t("console.facilities.hires.skippedToast"));
        }}
        onOpenChange={(o) => !o && setSkipping(null)}
      />
      <ReasonDialog
        body={t("console.facilities.hires.cancelBody", { count: s.upcoming })}
        confirmLabel={t("console.facilities.hires.cancelSeries")}
        isOpen={cancelling}
        reasonHint={t("console.facilities.bookings.hirerSeesReason")}
        title={t("console.facilities.hires.cancelTitle", { title: s.title })}
        onConfirm={async (reason) => {
          try {
            const r = await cancel.mutateAsync({ seriesId: s.id, reason });
            notify.success(
              t("console.facilities.hires.cancelledToast", {
                cancelled: r.cancelled,
                paid: r.leftPaid,
              }),
            );
          } catch (e) {
            notify.apiError(e);
            throw e;
          }
        }}
        onOpenChange={setCancelling}
      />
      {settling ? (
        <DepositSettleDialog booking={settling} onClose={() => setSettling(null)} />
      ) : null}
    </ResourceDrawer>
  );
}
