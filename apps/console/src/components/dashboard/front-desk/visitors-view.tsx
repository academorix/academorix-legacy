import { newIdempotencyKey, type DayPassView, type VisitorView } from "@academorix/api";
import {
  frontDeskKeys,
  useAdminPayers,
  useApi,
  useAssignVisitorEscort,
  useCheckInVisitor,
  useCheckOutVisitor,
  useDayPasses,
  useDayPassVenues,
  useRedeemDayPass,
  useSellDayPass,
  useVisitorLog,
} from "@academorix/api/react";
import {
  formatMoney,
  VISITOR_PURPOSES,
  purposeNearMinors,
  type DayPassVenue,
  type Id,
  type VisitorPurpose,
} from "@academorix/domain";
import { ArrowRightFromSquare, ShieldCheck } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useQuery } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { useNavigate } from "react-router";

import { Bound, errorText, NoAccess } from "../commerce/kit";
import { notify } from "@/components/platform/notify";
import {
  ResourcePageHeader,
  ResourceTable,
  useResource,
  type ResourceColumn,
  type RowAction,
} from "../crud";
import { KpiStrip, MetricKpi } from "../analytics";
import { OverlaySheet, ResourceDrawer } from "../drawer";
import { CreateFlow, defineCreateFlow, type FlowValues } from "../flows";
import { plural } from "../labels";
import { EmptyNote, Panel } from "../ui";
import { timeOf, useDeskCan, VisitorFlagPill, VisitorStatusPill } from "./kit";

/*
 * /front-desk/visitors — the visitor log and day passes.
 *
 *   Visitor log   name, host, purpose, badge, in/out. Minimal PII (no phone or ID number);
 *                 names are redacted 30 days after sign-out. A visitor going where children
 *                 are needs a staff escort — until then the row carries the red
 *                 "can't be alone with minors" flag.
 *   Day passes    per-venue daily capacity; a sale is a commerce order (invoice, tax, ledger).
 *
 * Overlays: /front-desk/visitors/new (sign in, drawer) · /front-desk/visitors/day-pass (sale).
 */

type Scope = "on_site" | "today" | "recent";
const SCOPES: readonly { id: Scope; label: string }[] = [
  { id: "on_site", label: "On site" },
  { id: "today", label: "Today" },
  { id: "recent", label: "Earlier (in retention)" },
];
const purposeLabel = (p: VisitorPurpose) => VISITOR_PURPOSES.find((x) => x.code === p)?.label ?? p;

const COLUMNS: readonly ResourceColumn<VisitorView>[] = [
  {
    id: "name",
    header: "Visitor",
    isPrimary: true,
    sortable: true,
    value: (v) => v.name,
    cell: (v) => (
      <span>
        <span className="font-medium">{v.name}</span>
        {v.company ? <span className="type-small block text-muted">{v.company}</span> : null}
      </span>
    ),
  },
  { id: "badge", header: "Badge", sortable: true, card: "field", value: (v) => v.badge },
  { id: "purpose", header: "Purpose", card: "subtitle", value: (v) => purposeLabel(v.purpose) },
  { id: "host", header: "Host", value: (v) => v.hostName },
  { id: "area", header: "Area", value: (v) => v.area },
  {
    id: "escort",
    header: "Escort",
    value: (v) => v.escortName ?? (v.nearMinors ? "Needed" : "—"),
    cell: (v) =>
      v.flags.length ? (
        <span className="flex flex-wrap gap-1">
          {v.flags.map((f) => (
            <VisitorFlagPill key={f} flag={f} />
          ))}
        </span>
      ) : (
        <span>{v.escortName ?? <span className="text-muted">—</span>}</span>
      ),
  },
  {
    id: "in",
    header: "In",
    sortable: true,
    value: (v) => v.inAt,
    cell: (v) => <span className="type-data">{timeOf(v.inAt)}</span>,
  },
  {
    id: "out",
    header: "Out",
    sortable: true,
    value: (v) => v.outAt ?? "",
    cell: (v) => <span className="type-data">{v.outAt ? timeOf(v.outAt) : "—"}</span>,
  },
  {
    id: "status",
    header: "Status",
    card: "status",
    value: (v) => (v.redactedAt ? "Redacted" : v.outAt ? "Signed out" : "On site"),
    cell: (v) => <VisitorStatusPill v={v} />,
  },
  {
    id: "retain",
    header: "Name kept until",
    defaultHidden: true,
    value: (v) => v.retainUntil?.slice(0, 10) ?? "",
  },
];

export function VisitorsView() {
  const navigate = useNavigate();
  const api = useApi();
  const manage = useDeskCan("visitors.manage");
  const read = useDeskCan("reception.use");
  const log = useVisitorLog();
  const [scope, setScope] = useState<Scope>("on_site");
  // Same cache entry as useVisitorLog; `select` picks the rows for the table.
  const list = useQuery({
    queryKey: frontDeskKeys.visitors(),
    queryFn: () => api.visitorLog(),
    select: (d) => (scope === "on_site" ? d.onSite : scope === "today" ? d.today : d.recent),
    enabled: manage.can || read.can,
  });
  const visitors = useResource<VisitorView>({
    noun: "visitor",
    plural: "visitors",
    module: "M9",
    list,
  });
  const out = useCheckOutVisitor();
  const escort = useAssignVisitorEscort();
  const [escorting, setEscorting] = useState<VisitorView | null>(null);

  if (!manage.can && !read.can)
    return (
      <div className="space-y-6">
        <ResourcePageHeader module="M9" status="live" title="Visitors & day passes" />
        <NoAccess what="the visitor log" />
      </div>
    );

  const signOut = async (v: VisitorView) => {
    try {
      await out.mutateAsync({ visitorId: v.id });
      notify.success(`${v.name} signed out`, { description: `Badge ${v.badge} is free again` });
    } catch (e) {
      notify.danger("Couldn't sign out", { description: errorText(e) });
    }
  };

  const rowActions: RowAction<VisitorView>[] = manage.can
    ? [
        {
          id: "escort",
          label: "Assign escort",
          icon: <ShieldCheck aria-hidden className="size-4" />,
          onAction: (v) => (v.outAt ? undefined : setEscorting(v)),
        },
        {
          id: "out",
          label: "Sign out",
          icon: <ArrowRightFromSquare aria-hidden className="size-4 rtl:-scale-x-100" />,
          onAction: (v) => (v.outAt ? undefined : signOut(v)),
        },
      ]
    : [];

  const alerts = log.data?.onSite.filter((v) => v.flags.includes("unescorted_with_minors")) ?? [];

  return (
    <div className="space-y-6">
      <ResourcePageHeader
        count={log.data?.onSite.length}
        description={
          <>
            Who is on site, who they're with and why. Names only — no phone or ID numbers — and
            names are redacted {log.data?.retentionDays ?? 30} days after sign-out. A visitor is
            never alone with minors: anyone going where children are needs a staff escort.
            {!manage.can ? " Your role can read the log but not change it." : ""}
          </>
        }
        module="M9"
        primary={
          manage.can
            ? { label: "Log visitor", module: "M9", onPress: () => void navigate("new") }
            : undefined
        }
        secondary={
          manage.can ? (
            <Button variant="secondary" onPress={() => void navigate("day-pass")}>
              Sell day pass
            </Button>
          ) : null
        }
        status="live"
        title="Visitors & day passes"
      />
      {alerts.length ? (
        <div className="rounded-md border border-danger/40 bg-danger/10 p-3" role="alert">
          <p className="font-semibold">
            {plural(alerts.length, "visitor")} near minors without an escort
          </p>
          <p className="type-small">
            {alerts.map((v) => `${v.name} (${v.badge}, ${v.area})`).join(" · ")} — assign a staff
            escort now.
          </p>
          {manage.can ? (
            <Button
              className="mt-2"
              size="sm"
              variant="secondary"
              onPress={() => setEscorting(alerts[0]!)}
            >
              Assign escort
            </Button>
          ) : null}
        </div>
      ) : null}
      <ResourceTable
        ariaLabel="Visitor log"
        columns={COLUMNS}
        csvFilename="visitors"
        empty={{ title: "Nobody on site", pictogram: "guardian" }}
        filters={[
          {
            id: "scope",
            label: "Show",
            allLabel: "On site",
            options: SCOPES.filter((s) => s.id !== "on_site"),
            value: scope === "on_site" ? "all" : scope,
            onChange: (v) => setScope(v === "all" || !v ? "on_site" : (v as Scope)),
          },
        ]}
        getRowId={(v) => v.id}
        initialSort={{ column: "in", direction: "descending" }}
        resource={visitors}
        rowActions={rowActions}
        searchPlaceholder="Name, badge, host or area"
        selectable={false}
      />
      <DayPasses canSell={manage.can} />
      <EscortPicker
        escorts={log.data?.escorts ?? []}
        visitor={escorting}
        onClose={() => setEscorting(null)}
        onPick={async (userId) => {
          if (!escorting) return;
          try {
            await escort.mutateAsync({
              visitorId: escorting.id,
              escortUserId: userId as Id<"user">,
            });
            notify.success("Escort assigned", {
              description: `${escorting.name} is with a staff member`,
            });
            setEscorting(null);
          } catch (e) {
            notify.danger("Couldn't assign", { description: errorText(e) });
          }
        }}
      />
    </div>
  );
}

// --- day passes ---------------------------------------------------------------------------------

function DayPasses({ canSell }: { canSell: boolean }) {
  const venues = useDayPassVenues();
  const passes = useDayPasses();
  const redeem = useRedeemDayPass();
  const scan = async (p: DayPassView) => {
    try {
      await redeem.mutateAsync({ passId: p.id });
      notify.success("Pass used", { description: `${p.holderName} · ${p.venueName}` });
    } catch (e) {
      notify.danger("Can't use this pass", { description: errorText(e) });
    }
  };
  return (
    <Panel
      description="Capacity per venue per day; each sale is a commerce order"
      title="Day passes today"
    >
      {venues.data?.length ? (
        <KpiStrip label="Day passes today">
          {venues.data.map((v) => (
            <MetricKpi
              key={v.id}
              detail={`${v.sold} sold · ${formatMoney(v.price)} · ${v.branchName}`}
              display={`${v.remaining} left`}
              label={v.name}
              tone={v.remaining === 0 ? "danger" : v.remaining <= 2 ? "warning" : undefined}
              value={v.remaining}
            />
          ))}
        </KpiStrip>
      ) : null}
      {passes.data?.length ? (
        <ul className="mt-4 divide-y divide-separator" aria-label="Passes sold today">
          {passes.data.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-2 py-2">
              <span className="min-w-0 flex-1">
                <span className="font-medium">{p.holderName}</span>
                <span className="type-small block text-muted">
                  {p.venueName} · {p.orderNumber ?? "desk sale"} · sold {timeOf(p.soldAt)} by{" "}
                  {p.soldByName}
                </span>
              </span>
              <span className="type-small">
                {p.status === "used"
                  ? `Used ${p.usedAt ? timeOf(p.usedAt) : ""}`
                  : p.status === "void"
                    ? "Void"
                    : "Valid"}
              </span>
              {canSell && p.status === "valid" ? (
                <Button size="sm" variant="secondary" onPress={() => void scan(p)}>
                  Let in
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <EmptyNote title="No passes sold today" />
      )}
    </Panel>
  );
}

// --- escort picker (a quick sm drawer) --------------------------------------------------------------

function EscortPicker({
  visitor,
  escorts,
  onClose,
  onPick,
}: {
  visitor: VisitorView | null;
  escorts: readonly { userId: string; name: string }[];
  onClose: () => void;
  onPick: (userId: string) => Promise<void>;
}) {
  const [pick, setPick] = useState("");
  return (
    <EscortSheet isOpen={visitor !== null} onClose={onClose}>
      {visitor ? (
        <EscortBody
          escorts={escorts}
          pick={pick}
          setPick={setPick}
          visitor={visitor}
          onPick={onPick}
        />
      ) : null}
    </EscortSheet>
  );
}

function EscortSheet({
  isOpen,
  onClose,
  children,
}: {
  isOpen: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <OverlaySheet
      ariaLabel="Assign escort"
      isOpen={isOpen}
      size="sm"
      onOpenChange={(o) => !o && onClose()}
    >
      {children}
    </OverlaySheet>
  );
}

function EscortBody({
  visitor,
  escorts,
  pick,
  setPick,
  onPick,
}: {
  visitor: VisitorView;
  escorts: readonly { userId: string; name: string }[];
  pick: string;
  setPick: (v: string) => void;
  onPick: (userId: string) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <ResourceDrawer
      primary={{
        label: "Assign escort",
        isDisabled: !pick,
        isPending: busy,
        onPress: () => {
          setBusy(true);
          void onPick(pick).finally(() => setBusy(false));
        },
      }}
      subtitle={`${visitor.name} · ${visitor.badge} · ${visitor.area}`}
      title="Assign a staff escort"
    >
      <p className="type-small mb-3 text-muted">
        The escort stays with the visitor while they're anywhere children are.
      </p>
      <Bound
        field={{
          name: "escort",
          label: "Staff member",
          kind: "select",
          required: true,
          options: escorts.map((e) => ({ id: e.userId, label: e.name })),
        }}
        value={pick || visitor.escortUserId || ""}
        onChange={(v) => setPick(String(v ?? ""))}
      />
    </ResourceDrawer>
  );
}

// --- /front-desk/visitors/new — sign a visitor in (drawer flow) ---------------------------------------

interface VisitorValues extends FlowValues {
  name: string;
  company: string;
  purpose: string;
  hostName: string;
  area: string;
  nearMinors: boolean;
  escortUserId: string | null;
  idempotencyKey: string;
}
interface VisitorData {
  escorts: readonly { userId: string; name: string }[];
  nextBadge: string;
}

export const visitorFlow = defineCreateFlow<VisitorValues, VisitorData>({
  id: "m9.visitor",
  resource: "visitors",
  tier: "drawer",
  module: "M9",
  title: "Log a visitor",
  description:
    "Name only — no phone or ID numbers. A visitor going where children are needs a staff escort before they go in.",
  submitLabel: "Sign in",
  review: false,
  draft: false,
  initialValues: () => ({
    name: "",
    company: "",
    purpose: "meeting",
    hostName: "",
    area: "",
    nearMinors: false,
    escortUserId: null,
    idempotencyKey: newIdempotencyKey(),
  }),
  steps: [
    {
      id: "visitor",
      title: "Visitor",
      fields: (d, v) => [
        {
          name: "name",
          label: "Name",
          kind: "text",
          required: true,
          placeholder: "Ahmed K.",
          description: `Badge ${d.nextBadge}`,
        },
        { name: "company", label: "Company", kind: "text" },
        {
          name: "purpose",
          label: "Purpose",
          kind: "select",
          required: true,
          options: VISITOR_PURPOSES.map((p) => ({ id: p.code, label: p.label })),
        },
        { name: "hostName", label: "Here to see", kind: "text", required: true },
        {
          name: "area",
          label: "Going to",
          kind: "text",
          required: true,
          placeholder: "Office, pool deck, pitch 2",
        },
        {
          name: "nearMinors",
          label: "Goes where children are",
          kind: "switch",
          description: purposeNearMinors(v.purpose as VisitorPurpose)
            ? "Usual for this purpose — an escort is required."
            : "Turn on for sessions, changing rooms, pool deck.",
        },
        {
          name: "escortUserId",
          label: "Staff escort",
          kind: "select",
          options: d.escorts.map((e) => ({ id: e.userId, label: e.name })),
          hidden: (x) => !x.nearMinors && !purposeNearMinors(x.purpose as VisitorPurpose),
          description:
            "Leave empty only if they wait at reception — the log flags them until someone is assigned.",
        },
      ],
      validate: (v): Record<string, string> =>
        /\d{5,}/.test(v.name.replace(/\s/g, ""))
          ? { name: "Just the name — no phone or ID numbers" }
          : {},
    },
  ],
});

export function VisitorCreateRoute() {
  const log = useVisitorLog();
  const checkIn = useCheckInVisitor();
  return (
    <CreateFlow
      data={log.data ? { escorts: log.data.escorts, nextBadge: log.data.nextBadge } : undefined}
      flow={visitorFlow}
      onSubmit={async (v) => {
        const near = v.nearMinors || purposeNearMinors(v.purpose as VisitorPurpose);
        const r = await checkIn.mutateAsync({
          idempotencyKey: v.idempotencyKey,
          name: v.name,
          company: v.company || null,
          purpose: v.purpose as VisitorPurpose,
          hostName: v.hostName,
          area: v.area,
          nearMinors: near,
          escortUserId: near ? v.escortUserId || null : null,
        });
        notify.success(`${r.name} signed in`, {
          description: r.flags.length ? `Badge ${r.badge} · needs an escort` : `Badge ${r.badge}`,
        });
        return { to: "/front-desk/visitors" };
      }}
    />
  );
}

// --- /front-desk/visitors/day-pass — sell day passes (drawer flow, review: money) ------------------

interface PassValues extends FlowValues {
  venueId: string;
  validOn: string;
  holders: string;
  payerUserId: string;
  idempotencyKey: string;
}
interface PassData {
  venues: readonly (DayPassVenue & { remaining: number })[];
  payers: readonly { userId: string; name: string }[];
  today: string;
}
const WALK_IN = "walk-in";
const namesOf = (s: string) =>
  s
    .split(/\n|,/)
    .map((x) => x.trim())
    .filter(Boolean);

export const dayPassFlow = defineCreateFlow<PassValues, PassData>({
  id: "m9.day-pass",
  resource: "visitors",
  tier: "drawer",
  module: "M9",
  title: "Sell day passes",
  description: "One commerce order for the sale; each holder gets a pass for that day.",
  submitLabel: "Sell",
  review: true,
  draft: false,
  initialValues: (d) => ({
    venueId: d.venues.find((v) => v.remaining > 0)?.id ?? d.venues[0]?.id ?? "",
    validOn: d.today,
    holders: "",
    payerUserId: WALK_IN,
    idempotencyKey: newIdempotencyKey(),
  }),
  steps: [
    {
      id: "pass",
      title: "Pass",
      fields: (d) => [
        {
          name: "venueId",
          label: "Venue",
          kind: "select",
          required: true,
          wide: true,
          options: d.venues.map((v) => ({
            id: v.id,
            label: `${v.name} · ${formatMoney(v.price)} · ${v.remaining} left today`,
          })),
        },
        { name: "validOn", label: "Valid on", kind: "date", required: true },
        {
          name: "holders",
          label: "Holders",
          kind: "textarea",
          required: true,
          wide: true,
          description: "One name per line — a pass each. Names only.",
        },
      ],
      validate: (v, d): Record<string, string> => {
        const n = namesOf(v.holders).length;
        const venue = d.venues.find((x) => x.id === v.venueId);
        if (!n) return { holders: "Add at least one holder" };
        if (namesOf(v.holders).some((x) => /\d{5,}/.test(x.replace(/\s/g, ""))))
          return { holders: "Names only — no phone or ID numbers" };
        if (venue && v.validOn === d.today && n > venue.remaining)
          return { holders: `Only ${venue.remaining} left for ${venue.name} today` };
        return {};
      },
    },
    {
      id: "payment",
      title: "Payment",
      fields: (d) => [
        {
          name: "payerUserId",
          label: "Charge to",
          kind: "select",
          required: true,
          wide: true,
          options: [
            { id: WALK_IN, label: "Walk-in — pay at the desk" },
            ...d.payers.map((p) => ({ id: p.userId, label: `${p.name} (family account)` })),
          ],
          description: "The order is invoiced at once; collect payment on the order.",
        },
      ],
      summarize: (v, d) => {
        const venue = d.venues.find((x) => x.id === v.venueId);
        const n = namesOf(v.holders).length;
        return venue
          ? [
              { label: "Passes", value: `${n} × ${formatMoney(venue.price)} (before tax)` },
              { label: "Holders", value: namesOf(v.holders).join(", ") },
            ]
          : [];
      },
    },
  ],
});

export function DayPassSaleRoute() {
  const venues = useDayPassVenues();
  const payers = useAdminPayers();
  const sell = useSellDayPass();
  const today = venues.data?.[0]?.date;
  return (
    <CreateFlow
      data={
        venues.data && payers.data && today
          ? {
              venues: venues.data,
              payers: payers.data.map((p) => ({ userId: p.userId, name: p.name })),
              today,
            }
          : undefined
      }
      flow={dayPassFlow}
      onSubmit={async (v) => {
        const r = await sell.mutateAsync({
          idempotencyKey: v.idempotencyKey,
          venueId: v.venueId,
          validOn: v.validOn,
          holderNames: namesOf(v.holders),
          payerUserId: v.payerUserId === WALK_IN ? null : (v.payerUserId as Id<"user">),
        });
        notify.success(`${plural(r.passes.length, "pass", "passes")} sold`, {
          description: `${r.orderNumber} · ${formatMoney(r.total)}`,
        });
        return { to: "/front-desk/visitors" };
      }}
    />
  );
}
