import type { ArrivalRow, ReceptionBoard, ReceptionSession, WalkInMatch } from "@academorix/api";
import { useDeskCheckIn } from "@academorix/api/react";
import { formatMoney, type Id } from "@academorix/domain";
import {
  CircleCheck,
  CreditCard,
  Person,
  ShieldExclamation,
  TriangleExclamation,
  Xmark,
} from "@gravity-ui/icons";
import { Button, Chip } from "@heroui/react";
import { useNavigate } from "react-router";

import { notify } from "@/components/platform/notify";
import { useT } from "@/lib/i18n";

import { errorText } from "../commerce/kit";
import { ArrivalPill, timeOf } from "../front-desk/kit";
import { RoleAvatar } from "../role-avatar";
import { Panel } from "../ui";

/*
 * The Desk's member card: who is at the desk, from the walk-in lookup and today's board — photo,
 * today's status, balance due, today's sessions (check in, hand over), the people approved to
 * collect (names + relationship only) and the alerts the desk may see. A medical alert is a flag
 * only; the detail stays on the time-gated medical card. Nothing from safeguarding.
 */

type Row = { s: ReceptionSession; a: ArrivalRow };

const camel = (s: string) => s.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());

export function MemberCard({
  m,
  board,
  onClose,
  onPickup,
  onFind,
}: {
  m: WalkInMatch;
  board: ReceptionBoard | undefined;
  onClose: () => void;
  onPickup: (session: ReceptionSession, row: ArrivalRow) => void;
  /** A guardian's child: look them up. */
  onFind: (name: string) => void;
}) {
  const t = useT();
  const navigate = useNavigate();
  const checkIn = useDeskCheckIn();
  const ids = new Set<string>(m.kind === "athlete" ? [m.id] : m.children.map((c) => c.id));
  const rows: Row[] = (board?.sessions ?? []).flatMap((s) =>
    s.cancelled ? [] : s.arrivals.filter((a) => ids.has(a.athleteId)).map((a) => ({ s, a })),
  );
  const photo = m.kind === "athlete" ? rows[0]?.a.photoUrl : null;
  const pickup = new Map(
    rows.flatMap(({ a }) => a.pickupList.map((p) => [p.authorisationId, p] as const)),
  );
  const relation = (r: string) =>
    r === "grandparent"
      ? t("console.athletes.relationship.grandparent")
      : t.dynamic(`mobile.labels.pickupRelation.${camel(r)}`, r.replace(/_/g, " "));
  const medical = rows.some(({ a }) => a.hasMedicalAlert);
  const noPickup = rows.some(
    ({ a }) => a.pickupList.length === 0 && a.state !== "picked_up" && a.state !== "not_coming",
  );

  const doCheckIn = async ({ s, a }: Row) => {
    try {
      await checkIn.mutateAsync({
        eventId: s.eventId,
        athleteIds: [a.athleteId as Id<"athlete">],
        stage: "checked_in",
      });
      notify.success(t("console.rest.reception.personCheckedIn", { name: a.name.split(" ")[0] }), {
        description: s.title,
      });
    } catch (e) {
      notify.danger(t("console.rest.reception.checkInFailed"), { description: errorText(e) });
    }
  };

  return (
    <Panel
      action={
        <Button
          isIconOnly
          aria-label={t("console.desk.card.close")}
          className="size-11"
          variant="ghost"
          onPress={onClose}
        >
          <Xmark aria-hidden className="size-4" />
        </Button>
      }
      title={t("console.desk.card.title")}
    >
      <div className="space-y-4" data-testid="desk-member-card">
        <div className="flex items-center gap-3">
          {photo ? (
            <img alt="" className="size-16 shrink-0 rounded-full object-cover" src={photo} />
          ) : (
            <RoleAvatar
              className="size-16"
              name={m.name}
              role={m.kind === "athlete" ? "athlete" : "guardian"}
            />
          )}
          <div className="min-w-0">
            <p className="bidi-name type-h3 truncate" dir="auto">
              {m.name}
            </p>
            <p className="type-small text-muted">{m.detail}</p>
            <Chip className="mt-1" size="sm" variant="soft">
              <Person aria-hidden className="size-3" />
              <Chip.Label>
                {m.kind === "athlete"
                  ? t("console.rest.reception.athlete")
                  : t("console.rest.reception.guardian")}
              </Chip.Label>
            </Chip>
          </div>
        </div>

        {/* Balance: what is owed, and the way to take it. */}
        <div className="flex flex-wrap items-center gap-2 rounded-md border border-separator px-3 py-2">
          {m.amountDue ? (
            <Chip color="warning" size="sm" variant="soft">
              <TriangleExclamation aria-hidden className="size-3" />
              <Chip.Label>
                {t("console.desk.card.due", { amount: formatMoney(m.amountDue) })}
              </Chip.Label>
            </Chip>
          ) : (
            <Chip color="success" size="sm" variant="soft">
              <CircleCheck aria-hidden className="size-3" />
              <Chip.Label>{t("console.desk.card.noBalance")}</Chip.Label>
            </Chip>
          )}
          {m.openInvoices ? (
            <span className="type-small text-muted">
              {t("console.rest.reception.openInvoices", { count: m.openInvoices })}
            </span>
          ) : null}
          {board?.can.takePayment && m.payerUserId ? (
            <Button
              className="ms-auto min-h-11"
              size="sm"
              variant="secondary"
              onPress={() => void navigate(`/commerce/orders/new?payer=${m.payerUserId}`)}
            >
              <CreditCard aria-hidden className="size-4" />
              {t("console.rest.reception.takePayment")}
            </Button>
          ) : null}
        </div>

        {medical || noPickup ? (
          <ul aria-label={t("console.desk.card.alerts")} className="space-y-1">
            {medical ? (
              <li className="type-small flex items-start gap-1.5 text-warning">
                <ShieldExclamation aria-hidden className="mt-0.5 size-3.5 shrink-0" />
                {t("console.desk.card.medical")}
              </li>
            ) : null}
            {noPickup ? (
              <li className="type-small flex items-start gap-1.5 text-warning">
                <TriangleExclamation aria-hidden className="mt-0.5 size-3.5 shrink-0" />
                {t("console.desk.alert.noPickupPeople", { count: 1 })}
              </li>
            ) : null}
          </ul>
        ) : null}

        <section aria-labelledby="desk-card-today" className="space-y-2">
          <h3 className="type-label text-muted" id="desk-card-today">
            {t("console.desk.card.today")}
          </h3>
          {rows.length === 0 ? (
            <p className="type-small text-muted">{t("console.desk.card.noSession")}</p>
          ) : (
            <ul className="divide-y divide-separator">
              {rows.map((r) => (
                <li
                  key={`${r.s.eventId}:${r.a.athleteId}`}
                  className="flex flex-wrap items-center gap-2 py-2"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">
                      {m.kind === "guardian" ? `${r.a.name} · ` : ""}
                      {r.s.title}
                    </span>
                    <span className="type-small block text-muted tabular-nums">
                      {timeOf(r.s.startsAt)}–{timeOf(r.s.endsAt)} · {r.s.venue}
                    </span>
                  </span>
                  <ArrivalPill state={r.a.state} />
                  {r.s.canCheckIn && (r.a.state === "expected" || r.a.state === "arrived") ? (
                    <Button
                      className="min-h-11"
                      isPending={checkIn.isPending}
                      size="sm"
                      variant="secondary"
                      onPress={() => void doCheckIn(r)}
                    >
                      {t("console.rest.reception.checkIn")}
                    </Button>
                  ) : null}
                  {r.s.canCheckIn &&
                  ["arrived", "checked_in", "in_session", "done"].includes(r.a.state) ? (
                    <Button
                      className="min-h-11"
                      size="sm"
                      variant="tertiary"
                      onPress={() => onPickup(r.s, r.a)}
                    >
                      {t("console.rest.reception.pickup")}
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </section>

        {rows.length ? (
          <section aria-labelledby="desk-card-pickup" className="space-y-2">
            <h3 className="type-label text-muted" id="desk-card-pickup">
              {t("console.desk.card.pickupPeople")}
            </h3>
            {pickup.size ? (
              <ul className="space-y-1">
                {[...pickup.values()].map((p) => (
                  <li key={p.authorisationId} className="type-small">
                    <span className="bidi-name font-medium" dir="auto">
                      {p.name}
                    </span>{" "}
                    <span className="text-muted">
                      ·{" "}
                      {p.isGuardian
                        ? t("console.rest.reception.guardianLower")
                        : relation(p.relationship)}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="type-small text-muted">{t("console.desk.card.noPickupPeople")}</p>
            )}
          </section>
        ) : null}

        <div className="flex flex-wrap gap-2 border-t border-separator pt-3">
          {m.kind === "guardian"
            ? m.children.map((c) => (
                <Button
                  key={c.id}
                  className="min-h-11"
                  size="sm"
                  variant="ghost"
                  onPress={() => onFind(c.name)}
                >
                  {c.name}
                </Button>
              ))
            : null}
          {m.kind === "athlete" ? (
            <Button
              className="min-h-11"
              size="sm"
              variant="ghost"
              onPress={() => void navigate(`/people/athletes/${m.id}`)}
            >
              {t("console.rest.reception.profile")}
            </Button>
          ) : null}
        </div>
      </div>
    </Panel>
  );
}
