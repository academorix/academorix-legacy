import { PageState } from "@/components/platform/page-states";
import type { EntitlementLot, EntitlementPlayerRow } from "@academorix/api";
import {
  useAdjustEntitlement,
  useDeferredRevenue,
  useEntitlementPlayers,
  useExtraAuthorizations,
  useGrantEntitlementException,
  usePlayerEntitlements,
  useStaffExtras,
} from "@academorix/api/react";
import { formatMoney, money } from "@academorix/domain";
import { Button } from "@heroui/react";
import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";

import { notify } from "@/components/platform";
import { EmptyState } from "@/components/platform/empty-state";
import { ListCutNote, listCut } from "@/components/platform/list-cut";
import { SummaryTable } from "@/components/platform/summary-table";
import { useT } from "@/lib/i18n";

import { useParamPatch, useSheetTarget } from "../crud/use-sheet-target";
import type { FieldValue, FormField, FormValues } from "../crud/types";
import { ALL, FilterSelect, SearchFilter } from "../filters";
import {
  DrawerSection,
  OverlayForm,
  OverlaySheet,
  ResourceDrawer,
  useOverlayLayer,
} from "../drawer";
import { PageShell } from "../layout";
import { SettingsFields } from "../settings/kit";
import { NoAccess, useCommerceToasts } from "./kit";
import {
  ENTITLEMENT_FILTERS,
  ENTITLEMENT_LIST_CAP,
  type EntitlementFilter,
  filterPlayers,
  isEntitlementFilter,
} from "./session-money-model";
import { nextToLapse, splitLots } from "./holdings-model";
import { academyToday } from "../datetime";

/*
 * Spec 058 E.27 — Finance › Entitlements: session units per player (entitlements.view).
 *
 * The list shows each player's usable and reserved units, this cycle's allowance used / included,
 * units expiring within 7 days and what waits in the exceptions queue. A player opens a drawer
 * with the cycle, every lot, the reservations with their deadline, the unit history, their extra
 * sessions and the payers' authorizations. The Adjust drawer grants or removes units, or grants
 * an exception (free sessions, optionally crediting an invoice) — each with a mandatory reason
 * that goes to the audit log (AC-11). The server checks entitlements.adjust / .exception.
 */

type T = ReturnType<typeof useT>;
const denied = (e: unknown) => (e as { code?: string } | null)?.code === "permission_denied";

export function EntitlementsView() {
  const t = useT();
  const [params] = useSearchParams();
  const players = useEntitlementPlayers();
  const deferred = useDeferredRevenue();
  // The filter lives in the address; the typed name never does (ui.md 5g: no name in an address).
  const [search, setSearch] = useState("");
  const rawShow = params.get("show");
  const show: EntitlementFilter = isEntitlementFilter(rawShow) ? rawShow : "all";
  const [open, setOpen] = useSheetTarget("athleteId");
  const change = useParamPatch();
  const rows = useMemo(
    () => filterPlayers(players.data ?? [], search, show),
    [players.data, search, show],
  );
  const title = t("console.entitlements.title");

  if (players.isError && denied(players.error))
    return (
      <PageShell title={title} variant="list">
        <NoAccess what={t("console.entitlements.noAccessWhat")} />
      </PageShell>
    );

  return (
    <PageShell
      actions={
        <Link
          className="type-small font-medium underline-offset-2 hover:underline"
          to="/finance/exceptions"
        >
          {t("console.entitlements.toExceptions")}
        </Link>
      }
      description={t("console.entitlements.description")}
      title={title}
      variant="list"
    >
      <div className="space-y-4">
        {deferred.data?.length ? (
          <p className="type-small text-muted">
            {t("console.entitlements.deferred", {
              amount: deferred.data.map((d) => formatMoney(money(d.minor, d.currency))).join(" · "),
            })}
          </p>
        ) : null}
        <div className="flex flex-wrap items-end gap-3">
          <SearchFilter
            label={t("console.entitlements.search")}
            placeholder={t("console.entitlements.searchPlaceholder")}
            value={search}
            onChange={setSearch}
          />
          <FilterSelect
            allLabel={t("console.money.r164.filter.all")}
            label={t("console.money.r164.filter.label")}
            options={ENTITLEMENT_FILTERS.filter((f) => f !== "all").map((f) => ({
              id: f,
              label: t.dynamic(`console.money.r164.filter.${f}`, f),
            }))}
            value={show === "all" ? ALL : show}
            onChange={(v) => change({ show: v === ALL ? null : v })}
          />
        </div>
        <PageState
          error={players.error}
          isPending={!players.data}
          onRetry={() => void players.refetch()}
          rows={6}
        >
          {!rows.length ? (
            players.data?.length ? (
              <EmptyState
                action={
                  <Button
                    size="sm"
                    variant="secondary"
                    onPress={() => {
                      setSearch("");
                      change({ show: null });
                    }}
                  >
                    {t("console.money.fu.clearFilters")}
                  </Button>
                }
                title={t("console.money.fu.noMatch")}
                why={t("console.money.fu.noMatchWhy")}
              />
            ) : (
              <EmptyState
                title={t("console.entitlements.empty")}
                why={t("console.entitlements.emptyWhy")}
              />
            )
          ) : (
            <>
              <ListCutNote cut={listCut(players.data?.length ?? 0, ENTITLEMENT_LIST_CAP)} />
              <PlayersTable rows={rows} onOpen={setOpen} />
            </>
          )}
        </PageState>
      </div>
      <OverlaySheet
        ariaLabel={t("console.entitlements.player")}
        isOpen={!!open}
        size="lg"
        onOpenChange={(o) => !o && setOpen(null)}
      >
        {open ? <PlayerDrawer athleteId={open} /> : null}
      </OverlaySheet>
    </PageShell>
  );
}

function PlayersTable({
  rows,
  onOpen,
}: {
  rows: readonly EntitlementPlayerRow[];
  onOpen: (athleteId: string) => void;
}) {
  const t = useT();
  return (
    <SummaryTable
      caption={t("console.entitlements.title")}
      columns={[
        {
          id: "name",
          header: t("console.entitlements.col.player"),
          cell: (p) => (
            <Button size="sm" variant="ghost" onPress={() => onOpen(p.athleteId)}>
              {p.athleteName}
            </Button>
          ),
        },
        {
          id: "cycle",
          header: t("console.entitlements.col.cycle"),
          align: "end",
          cell: (p) =>
            p.cycleIncluded === null
              ? "—"
              : t("console.entitlements.usedOf", {
                  used: p.cycleUsed ?? 0,
                  included: p.cycleIncluded,
                }),
        },
        {
          id: "available",
          header: t("console.entitlements.col.available"),
          align: "end",
          cell: (p) => p.available,
        },
        {
          id: "reserved",
          header: t("console.entitlements.col.reserved"),
          align: "end",
          cell: (p) => p.reserved,
        },
        {
          id: "expiring",
          header: t("console.entitlements.col.expiring"),
          align: "end",
          cell: (p) => p.expiringSoon || "—",
        },
        {
          id: "queue",
          header: t("console.entitlements.col.queue"),
          align: "end",
          cell: (p) =>
            p.openExtras + p.openExceptions
              ? t("console.entitlements.waiting", { count: p.openExtras + p.openExceptions })
              : "—",
        },
      ]}
      getRowId={(p) => p.athleteId}
      rows={rows}
    />
  );
}

const KIND_KEY: Record<string, string> = {
  grant: "console.entitlements.kind.grant",
  reserve: "console.entitlements.kind.reserve",
  release: "console.entitlements.kind.release",
  consume: "console.entitlements.kind.consume",
  consume_direct: "console.entitlements.kind.consume",
  forfeit: "console.entitlements.kind.forfeit",
  expire: "console.entitlements.kind.expire",
  reverse: "console.entitlements.kind.reverse",
  adjust: "console.entitlements.kind.adjust",
  exception: "console.entitlements.kind.exception",
};

const sourceLabel = (t: T, s: string) => t.dynamic(`console.entitlements.source.${s}`, s);

/** What the family can still use, in words: the total, the first lot to lapse, then lot by lot. */
function Holdings({ lots, available }: { lots: readonly EntitlementLot[]; available: number }) {
  const t = useT();
  const [today] = useState(() => academyToday());
  const { held, waiting } = splitLots(lots, today);
  const sum = { left: available, next: nextToLapse(held) };
  if (!held.length && !waiting.length && available <= 0)
    return <p className="type-small text-muted">{t("console.money.r164.holds.none")}</p>;
  return (
    <div className="space-y-2">
      <p className="type-small font-medium">
        {t("console.money.r164.holds.left", { count: sum.left })}
        {" · "}
        <span className="font-normal text-muted">
          {sum.next
            ? t("console.money.r164.holds.next", {
                units: sum.next.units,
                source: sourceLabel(t, sum.next.source),
                date: sum.next.on,
              })
            : t("console.money.r164.holds.noneLapse")}
        </span>
      </p>
      <ul className="type-small space-y-1">
        {held.map((l) => (
          <li key={l.id} className="text-muted">
            {t("console.money.r164.holds.lot", {
              left: l.left,
              of: l.of,
              source: sourceLabel(t, l.source),
            })}
            {" · "}
            {l.expiresOn
              ? t(
                  l.soon
                    ? "console.money.r164.holds.expiresSoon"
                    : "console.money.r164.holds.expiresOn",
                  { date: l.expiresOn },
                )
              : t("console.money.r164.holds.never")}
          </li>
        ))}
        {waiting.map((l) => (
          <li key={l.id} className="text-muted">
            {t("console.money.r164.holds.waiting", {
              units: l.units,
              source: sourceLabel(t, l.source),
              date: l.validFrom,
            })}
          </li>
        ))}
      </ul>
    </div>
  );
}

function PlayerDrawer({ athleteId }: { athleteId: string }) {
  const t = useT();
  const q = usePlayerEntitlements(athleteId);
  const extras = useStaffExtras({ athleteId });
  const auths = useExtraAuthorizations(athleteId);
  const [adjust, setAdjust] = useState<"adjust" | "exception" | null>(null);
  const c = q.data?.child;
  return (
    <ResourceDrawer
      hideCancel
      primary={{ label: t("console.entitlements.adjust"), onPress: () => setAdjust("adjust") }}
      secondary={[
        { label: t("console.entitlements.exception"), onPress: () => setAdjust("exception") },
      ]}
      subtitle={c ? t("console.entitlements.availableNow", { count: c.available }) : undefined}
      title={c?.athleteName ?? t("console.entitlements.player")}
    >
      <PageState error={q.error} isPending={!c} onRetry={() => void q.refetch()} rows={5}>
        {c ? (
          <div className="space-y-6">
            <DrawerSection title={t("console.money.r164.holds.title")}>
              <Holdings available={c.available} lots={c.lots} />
            </DrawerSection>
            <DrawerSection title={t("console.entitlements.cycle")}>
              <p className="type-small">
                {c.thisCycle
                  ? t("console.entitlements.cycleLine", {
                      used: c.thisCycle.used,
                      included: c.thisCycle.included,
                      reserved: c.thisCycle.reserved,
                      left: c.thisCycle.available,
                      end: c.thisCycle.cycleEnd ?? "—",
                    })
                  : t("console.entitlements.noAllowance")}
                {q.data?.extrasThisMonth
                  ? ` · ${t("console.entitlements.extrasMonth", { count: q.data.extrasThisMonth })}`
                  : ""}
              </p>
            </DrawerSection>
            <DrawerSection title={t("console.entitlements.lots")}>
              {c.lots.length ? (
                <SummaryTable
                  caption={t("console.entitlements.lots")}
                  columns={[
                    {
                      id: "src",
                      header: t("console.entitlements.col.source"),
                      cell: (l) => sourceLabel(t, l.source),
                    },
                    {
                      id: "avail",
                      header: t("console.entitlements.col.available"),
                      align: "end",
                      cell: (l) => `${l.available} / ${l.units}`,
                    },
                    {
                      id: "used",
                      header: t("console.entitlements.col.used"),
                      align: "end",
                      cell: (l) => l.consumed + l.forfeited,
                    },
                    {
                      id: "exp",
                      header: t("console.entitlements.col.expires"),
                      cell: (l) =>
                        l.isExpired
                          ? t("console.entitlements.expired")
                          : l.expiresOn
                            ? `${l.expiresOn}${l.expiringSoon ? ` · ${t("console.entitlements.soon")}` : ""}`
                            : t("console.entitlements.noExpiry"),
                    },
                  ]}
                  getRowId={(l) => l.id}
                  rows={c.lots}
                />
              ) : (
                <p className="type-small text-muted">{t("console.entitlements.noLots")}</p>
              )}
            </DrawerSection>
            <DrawerSection title={t("console.entitlements.reservations")}>
              {c.reservations.length ? (
                <SummaryTable
                  caption={t("console.entitlements.reservations")}
                  columns={[
                    {
                      id: "s",
                      header: t("console.entitlements.col.session"),
                      cell: (r) => r.sessionId,
                    },
                    {
                      id: "src",
                      header: t("console.entitlements.col.source"),
                      cell: (r) => sourceLabel(t, r.source),
                    },
                    {
                      id: "u",
                      header: t("console.entitlements.col.units"),
                      align: "end",
                      cell: (r) => (r.amount ? formatMoney(r.amount) : r.units),
                    },
                    {
                      id: "d",
                      header: t("console.entitlements.col.deadline"),
                      cell: (r) => r.cancelDeadline.slice(0, 16).replace("T", " "),
                    },
                  ]}
                  getRowId={(r) => r.bookingId}
                  rows={c.reservations}
                />
              ) : (
                <p className="type-small text-muted">{t("console.entitlements.noReservations")}</p>
              )}
            </DrawerSection>
            <DrawerSection title={t("console.entitlements.extras")}>
              {extras.data?.extras.length ? (
                <SummaryTable
                  caption={t("console.entitlements.extras")}
                  columns={[
                    {
                      id: "d",
                      header: t("console.entitlements.col.date"),
                      cell: (x) => x.attendedOn,
                    },
                    {
                      id: "st",
                      header: t("console.entitlements.col.status"),
                      cell: (x) => t.dynamic(`console.exceptions.status.${x.status}`, x.status),
                    },
                    {
                      id: "a",
                      header: t("console.entitlements.col.amount"),
                      align: "end",
                      cell: (x) => (x.amount ? formatMoney(x.amount) : "—"),
                    },
                  ]}
                  getRowId={(x) => x.id}
                  rows={extras.data.extras}
                />
              ) : (
                <p className="type-small text-muted">{t("console.entitlements.noExtras")}</p>
              )}
              {auths.data?.length ? (
                <p className="type-small mt-2 text-muted">
                  {auths.data
                    .map((a) =>
                      a.revokedAt
                        ? t("console.entitlements.authRevoked", {
                            date: a.authorizedAt.slice(0, 10),
                          })
                        : a.scope === "standing"
                          ? t("console.entitlements.authStanding", {
                              limit: a.maxPerMonth ?? "∞",
                              version: a.consentVersion,
                            })
                          : t("console.entitlements.authSession", { version: a.consentVersion }),
                    )
                    .join(" · ")}
                </p>
              ) : null}
            </DrawerSection>
            <DrawerSection title={t("console.entitlements.history")}>
              {c.history.length ? (
                <SummaryTable
                  caption={t("console.entitlements.history")}
                  columns={[
                    {
                      id: "at",
                      header: t("console.entitlements.col.date"),
                      cell: (h) => h.at.slice(0, 16).replace("T", " "),
                    },
                    {
                      id: "k",
                      header: t("console.entitlements.col.what"),
                      cell: (h) => t.dynamic(KIND_KEY[h.kind] ?? h.kind, h.kind),
                    },
                    {
                      id: "chg",
                      header: t("console.entitlements.col.change"),
                      align: "end",
                      cell: (h) =>
                        h.availableChange > 0 ? `+${h.availableChange}` : String(h.availableChange),
                    },
                  ]}
                  getRowId={(h) => h.id}
                  rows={c.history}
                />
              ) : (
                <p className="type-small text-muted">{t("console.entitlements.noHistory")}</p>
              )}
            </DrawerSection>
          </div>
        ) : null}
      </PageState>
      <OverlaySheet
        ariaLabel={t("console.entitlements.adjust")}
        isOpen={adjust !== null}
        size="md"
        onOpenChange={(o) => !o && setAdjust(null)}
      >
        {adjust ? <AdjustForm athleteId={athleteId} mode={adjust} /> : null}
      </OverlaySheet>
    </ResourceDrawer>
  );
}

/**
 * The Adjust drawer (AC-11): give or take back units, or grant an exception (free sessions past
 * what was paid; optionally crediting an invoice to the payer's wallet). A reason is required.
 */
export function AdjustForm({
  athleteId,
  mode,
}: {
  athleteId: string;
  mode: "adjust" | "exception";
}) {
  const t = useT();
  const layer = useOverlayLayer();
  const adjust = useAdjustEntitlement();
  const exception = useGrantEntitlementException();
  const { errorText } = useCommerceToasts();
  const [values, setValues] = useState<FormValues>({
    direction: "add",
    units: 1,
    validDays: null,
    reason: "",
    creditInvoiceId: "",
    creditMinor: null,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (n: string, v: FieldValue) => {
    setValues((x) => ({ ...x, [n]: v }));
    setErrors((x) => ({ ...x, [n]: "" }));
  };
  const fields: FormField<FormValues>[] = [
    ...(mode === "adjust"
      ? ([
          {
            name: "direction",
            label: t("console.entitlements.form.direction"),
            kind: "select",
            options: [
              { id: "add", label: t("console.entitlements.form.add") },
              { id: "remove", label: t("console.entitlements.form.remove") },
            ],
          },
        ] as FormField<FormValues>[])
      : []),
    {
      name: "units",
      label: t("console.entitlements.form.units"),
      kind: "number",
      min: 1,
      max: 200,
    },
    {
      name: "validDays",
      label: t("console.entitlements.form.validDays"),
      kind: "number",
      min: 1,
      max: 730,
      description: t("console.entitlements.form.validDaysHint"),
      hidden: (v) => v.direction === "remove",
    },
    {
      name: "reason",
      label: t("console.entitlements.form.reason"),
      kind: "textarea",
      required: true,
      wide: true,
    },
    ...(mode === "exception"
      ? ([
          {
            name: "creditInvoiceId",
            label: t("console.entitlements.form.creditInvoice"),
            kind: "text",
            description: t("console.entitlements.form.creditInvoiceHint"),
          },
          {
            name: "creditMinor",
            label: t("console.entitlements.form.creditMinor"),
            kind: "number",
            min: 1,
          },
        ] as FormField<FormValues>[])
      : []),
  ];
  const save = async () => {
    const units = typeof values.units === "number" ? values.units : 0;
    const reason = String(values.reason ?? "").trim();
    const validDays = typeof values.validDays === "number" ? values.validDays : undefined;
    const e: Record<string, string> = {};
    if (!Number.isInteger(units) || units < 1) e.units = t("console.entitlements.form.unitsBad");
    if (reason.length < 5) e.reason = t("console.entitlements.form.reasonRequired");
    const invoice = String(values.creditInvoiceId ?? "").trim();
    const credit = typeof values.creditMinor === "number" ? values.creditMinor : null;
    if (mode === "exception" && !!invoice !== (credit !== null))
      e.creditMinor = t("console.entitlements.form.creditBoth");
    setErrors(e);
    if (Object.keys(e).length) return;
    try {
      const r =
        mode === "adjust"
          ? await adjust.mutateAsync({
              athleteId,
              units: values.direction === "remove" ? -units : units,
              reason,
              ...(validDays ? { validDays } : {}),
            })
          : await exception.mutateAsync({
              athleteId,
              units,
              reason,
              ...(validDays ? { validDays } : {}),
              ...(invoice && credit !== null
                ? { creditInvoiceId: invoice, creditMinor: credit }
                : {}),
            });
      notify.success(t("console.entitlements.form.done", { count: r.availableAfter }));
      layer.forceClose();
    } catch (err) {
      notify.danger(t("console.entitlements.form.failed"), { description: errorText(err) });
    }
  };
  return (
    <ResourceDrawer
      primary={{
        label:
          mode === "adjust"
            ? t("console.entitlements.adjust")
            : t("console.entitlements.exception"),
        onPress: () => void save(),
        isPending: adjust.isPending || exception.isPending,
      }}
      title={
        mode === "adjust" ? t("console.entitlements.adjust") : t("console.entitlements.exception")
      }
    >
      <OverlayForm
        id={`entitlement-${mode}`}
        isDirty={!!values.reason}
        onSubmit={() => void save()}
      >
        <p className="type-small mb-4 text-muted">
          {mode === "adjust"
            ? t("console.entitlements.form.adjustHint")
            : t("console.entitlements.form.exceptionHint")}
        </p>
        <SettingsFields errors={errors} fields={fields} values={values as never} onChange={set} />
      </OverlayForm>
    </ResourceDrawer>
  );
}
