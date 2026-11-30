import { PageState } from "@/components/platform/page-states";
import { useSessionBookings, useSessionReport } from "@academorix/api/react";
import { formatMoney, money } from "@academorix/domain";

import { AttentionChip, LifecycleChip } from "@/components/platform";
import { useT } from "@/components/i18n/i18n";

import {
  fundingPrice,
  reportWindow,
  sessionFunding,
  type AthleteFunding,
  type FundingState,
} from "./session-money-model";

/*
 * R1-64: how a session is paid for, athlete by athlete, in the session drawer. Who is booked and
 * what an online payment still owes come from the session's bookings; the source (plan allowance,
 * credits, pay as you go), the units, the price and its discounts come from the funding records
 * the session report carries, matched by booking. A role that cannot read the report still sees
 * the payment state. Nothing is worked out here and nothing is guessed: a booking with no funding
 * record says so.
 */

const denied = (e: unknown) => (e as { code?: string } | null)?.code === "permission_denied";

function StateChip({ state }: { state: FundingState }) {
  const t = useT();
  const label = t(`console.money.r164.funding.state.${state}`);
  if (state === "funded") return <LifecycleChip label={label} status="active" />;
  if (state === "waiting" || state === "reserved" || state === "payg")
    return <LifecycleChip label={label} status="pending" />;
  if (state === "cancelled" || state === "unknown" || state === "forfeited")
    return <LifecycleChip label={label} status="inactive" />;
  return <AttentionChip label={label} status="review" />;
}

export function SessionFunding({ eventId, startsAt }: { eventId: string; startsAt: string }) {
  const t = useT();
  const bookings = useSessionBookings(eventId);
  const win = reportWindow(startsAt);
  const report = useSessionReport(win ?? { from: "", to: "" }, {
    enabled: !!win && !!bookings.data?.bookings.length,
  });

  // A role with no say over bookings sees no funding section at all.
  if (bookings.isError && denied(bookings.error)) return null;
  const title = t("console.money.r164.funding.title");
  return (
    <section aria-label={title} className="space-y-2">
      <h3 className="type-label text-muted">{title}</h3>
      <PageState
        error={bookings.error}
        isPending={!bookings.data}
        onRetry={() => void bookings.refetch()}
        rows={2}
      >
        {bookings.data ? (
          !bookings.data.seats.bookable ? (
            <p className="type-small text-muted">{t("console.money.r164.funding.notBookable")}</p>
          ) : !bookings.data.bookings.length ? (
            <p className="type-small text-muted">{t("console.money.r164.funding.none")}</p>
          ) : (
            <>
              <ul className="space-y-2">
                {sessionFunding(
                  eventId,
                  bookings.data.bookings,
                  report.data?.sessions ?? null,
                  !!report.data && !report.data.truncated,
                ).map((f) => (
                  <FundingLine key={f.bookingId} f={f} />
                ))}
              </ul>
              {report.isError ? (
                <p className="type-small text-muted">
                  {t(
                    denied(report.error)
                      ? "console.money.r164.funding.noDetail"
                      : "console.money.fu.noDetailFailed",
                  )}
                </p>
              ) : null}
            </>
          )
        ) : null}
      </PageState>
    </section>
  );
}

function FundingLine({ f }: { f: AthleteFunding }) {
  const t = useT();
  const cur = f.currency;
  const fmt = (minor: number) => fundingPrice(minor, cur, (m, c) => formatMoney(money(m, c)));
  const parts: string[] = [];
  if (f.source) parts.push(t.dynamic(`console.money.r164.funding.source.${f.source}`, f.source));
  if (f.units > 0) parts.push(t("console.money.r164.funding.units", { count: f.units }));
  if (f.amountMinor !== null)
    parts.push(t("console.money.r164.funding.price", { amount: fmt(f.amountMinor) }));
  return (
    <li className="rounded-control border border-separator p-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="type-small font-medium">{f.athleteName}</span>
        <StateChip state={f.state} />
      </div>
      {parts.length ? <p className="type-small type-data text-muted">{parts.join(" · ")}</p> : null}
      {f.listMinor !== null && f.discountMinor > 0 ? (
        <p className="type-small type-data text-muted">
          {t("console.money.r164.funding.list", {
            list: fmt(f.listMinor),
            discount: fmt(f.discountMinor),
          })}
        </p>
      ) : null}
      {f.owed ? (
        <p className="type-small type-data">
          {t(
            f.owed.attended
              ? "console.money.r164.funding.owedAttended"
              : "console.money.r164.funding.owed",
            {
              amount: formatMoney(money(f.owed.amountMinor, f.owed.currency)),
              invoice: f.owed.invoiceId,
            },
          )}
        </p>
      ) : null}
    </li>
  );
}
