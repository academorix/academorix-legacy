import { EmptyState } from "@/components/platform/empty-state";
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
import { useMemo, useState, type ReactNode } from "react";
import { useNavigate } from "react-router";

import { Bound, errorText, NoAccess } from "../commerce/kit";
import { notify } from "@/components/platform/notify";
import {
  bulkConfirm,
  ResourcePageHeader,
  ResourceTable,
  runBulk,
  useResource,
  type ResourceColumn,
} from "../crud";
import { KpiStrip, MetricKpi } from "../analytics";
import { OverlaySheet, ResourceDrawer } from "../drawer";
import { CreateFlow, defineCreateFlow, type FlowValues } from "../flows";
import { Panel } from "../ui";
import { DayPassQrButton, DeskScanner } from "./desk-scan";
import { timeOf, useDeskCan, VisitorFlagPill, VisitorStatusPill } from "./kit";
import { useT } from "@/components/i18n/i18n";
import { fieldHelp } from "../help/registry";
import { Notice, useActionRunner, useDeclareActions, type ActionDef } from "@/components/platform";

type T = ReturnType<typeof useT>;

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
const scopesOf = (t: T): readonly { id: Scope; label: string }[] => [
  { id: "on_site", label: t("console.rest.frontDesk.onSite") },
  { id: "today", label: t("console.rest.visitors.scope.today") },
  { id: "recent", label: t("console.rest.visitors.scope.recent") },
];
const purposeLabel = (p: VisitorPurpose) => VISITOR_PURPOSES.find((x) => x.code === p)?.label ?? p;

const columnsOf = (t: T): readonly ResourceColumn<VisitorView>[] => [
  {
    id: "name",
    header: t("console.rest.visitors.col.visitor"),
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
  {
    id: "badge",
    header: t("console.rest.visitors.col.badge"),
    sortable: true,
    card: "field",
    value: (v) => v.badge,
  },
  {
    id: "purpose",
    header: t("console.rest.visitors.col.purpose"),
    card: "subtitle",
    value: (v) => purposeLabel(v.purpose),
  },
  { id: "host", header: t("console.rest.visitors.col.host"), value: (v) => v.hostName },
  { id: "area", header: t("console.rest.visitors.col.area"), value: (v) => v.area },
  {
    id: "escort",
    header: t("console.rest.visitors.col.escort"),
    value: (v) => v.escortName ?? (v.nearMinors ? t("console.rest.visitors.needed") : "—"),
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
    header: t("console.rest.visitors.col.in"),
    sortable: true,
    value: (v) => v.inAt,
    cell: (v) => <span className="type-data">{timeOf(v.inAt)}</span>,
  },
  {
    id: "out",
    header: t("console.rest.visitors.col.out"),
    sortable: true,
    value: (v) => v.outAt ?? "",
    cell: (v) => <span className="type-data">{v.outAt ? timeOf(v.outAt) : "—"}</span>,
  },
  {
    id: "status",
    header: t("console.rest.visitors.col.status"),
    card: "status",
    value: (v) =>
      v.redactedAt
        ? t("console.rest.frontDesk.redacted")
        : v.outAt
          ? t("console.rest.frontDesk.signedOut")
          : t("console.rest.frontDesk.onSite"),
    cell: (v) => <VisitorStatusPill v={v} />,
  },
  {
    id: "retain",
    header: t("console.rest.visitors.col.retain"),
    defaultHidden: true,
    value: (v) => v.retainUntil?.slice(0, 10) ?? "",
  },
];

export function VisitorsView() {
  const t = useT();
  const COLUMNS = useMemo(() => columnsOf(t), [t]);
  const SCOPES = useMemo(() => scopesOf(t), [t]);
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
  const out = useCheckOutVisitor({ networkMode: "always" });
  const escort = useAssignVisitorEscort({ networkMode: "always" });
  const [escorting, setEscorting] = useState<VisitorView | null>(null);

  const signOut = async (v: VisitorView) => {
    try {
      await out.mutateAsync({ visitorId: v.id });
      notify.success(t("console.rest.visitors.signedOutToast", { name: v.name }), {
        description: t("console.rest.visitors.badgeFree", { badge: v.badge }),
      });
    } catch (e) {
      notify.danger(t("console.rest.visitors.signOutFailed"), { description: errorText(e) });
    }
  };

  // The action system (R1-11): one visitor signs out or gets an escort straight away (free: the
  // badge comes back); a selection signs out behind the shared confirmation, since it frees every
  // badge at once. The escort picker is the action's own form.
  const runner = useActionRunner();
  const onSiteNow = (v: VisitorView) => !v.outAt && !v.redactedAt;
  const actionDefs: ActionDef<VisitorView>[] = [
    {
      id: "escort",
      label: t("console.rest.visitors.assignEscort"),
      icon: <ShieldCheck aria-hidden className="size-4" />,
      needs: "one",
      cost: "free",
      collects: true,
      allowed: manage.can,
      appliesTo: onSiteNow,
      run: ([v]) => setEscorting(v!),
    },
    {
      id: "out",
      label: t("console.rest.visitors.signOut"),
      icon: <ArrowRightFromSquare aria-hidden className="size-4 rtl:-scale-x-100" />,
      needs: "one",
      cost: "free",
      spots: ["row"],
      allowed: manage.can,
      appliesTo: onSiteNow,
      run: async ([v]) => {
        await signOut(v!);
      },
    },
    // End of day: sign out everyone selected who is still on site (badges are freed).
    {
      id: "out-all",
      label: t("console.rest.visitors.signOut"),
      icon: <ArrowRightFromSquare aria-hidden className="size-4 rtl:-scale-x-100" />,
      needs: "many",
      cost: "reversible",
      spots: ["bulk"],
      allowed: manage.can,
      confirm: (picked) =>
        bulkConfirm(t, t("console.rest.visitors.signOut"), picked.filter((v) => !v.outAt).length),
      run: (picked) =>
        runBulk(t, picked, (v) => out.mutateAsync({ visitorId: v.id }), {
          applies: (v) => !v.outAt,
        }),
    },
  ];
  useDeclareActions(t("console.actions.pageHeading"), actionDefs, runner);

  if (!manage.can && !read.can)
    return (
      <div className="space-y-6">
        <ResourcePageHeader module="M9" status="live" title={t("console.rest.visitors.title")} />
        <NoAccess what="the visitor log" />
      </div>
    );

  const alerts = log.data?.onSite.filter((v) => v.flags.includes("unescorted_with_minors")) ?? [];

  return (
    <div className="space-y-6">
      <ResourcePageHeader
        count={log.data?.onSite.length}
        description={
          <>
            {t("console.rest.visitors.description", { days: log.data?.retentionDays ?? 30 })}
            {!manage.can ? ` ${t("console.rest.visitors.readOnly")}` : ""}
          </>
        }
        module="M9"
        primary={
          manage.can
            ? {
                label: t("console.rest.reception.logVisitor"),
                module: "M9",
                onPress: () => void navigate("new"),
              }
            : undefined
        }
        secondary={
          manage.can ? (
            <Button variant="secondary" onPress={() => void navigate("day-pass")}>
              {t("console.rest.reception.sellDayPass")}
            </Button>
          ) : null
        }
        status="live"
        title={t("console.rest.visitors.title")}
      />
      {alerts.length ? (
        <Notice
          kind="danger"
          role="alert"
          title={t("console.rest.reception.visitorAlerts", { count: alerts.length })}
        >
          <p className="type-small">
            {t("console.rest.visitors.alertBody", {
              list: alerts.map((v) => `${v.name} (${v.badge}, ${v.area})`).join(" · "),
            })}
          </p>
          {manage.can ? (
            <Button
              className="mt-2"
              size="sm"
              variant="secondary"
              onPress={() => setEscorting(alerts[0]!)}
            >
              {t("console.rest.visitors.assignEscort")}
            </Button>
          ) : null}
        </Notice>
      ) : null}
      <ResourceTable
        actions={{ defs: actionDefs, runner }}
        ariaLabel={t("console.rest.visitors.log")}
        columns={COLUMNS}
        csvFilename="visitors"
        empty={{ title: t("console.rest.visitors.nobodyOnSite"), pictogram: "guardian" }}
        filters={[
          {
            id: "scope",
            label: t("console.rest.visitors.show"),
            allLabel: t("console.rest.frontDesk.onSite"),
            options: SCOPES.filter((s) => s.id !== "on_site"),
            value: scope === "on_site" ? "all" : scope,
            onChange: (v) => setScope(v === "all" || !v ? "on_site" : (v as Scope)),
          },
        ]}
        getRowId={(v) => v.id}
        initialSort={{ column: "in", direction: "descending" }}
        resource={visitors}
        searchPlaceholder={t("console.rest.visitors.search")}
      />
      {runner.host}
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
            notify.success(t("console.rest.visitors.escortAssigned"), {
              description: t("console.rest.visitors.escortAssignedHint", { name: escorting.name }),
            });
            setEscorting(null);
          } catch (e) {
            notify.danger(t("console.rest.visitors.assignFailed"), { description: errorText(e) });
          }
        }}
      />
    </div>
  );
}

// --- day passes ---------------------------------------------------------------------------------

function DayPasses({ canSell }: { canSell: boolean }) {
  const t = useT();
  const venues = useDayPassVenues();
  const passes = useDayPasses();
  const redeem = useRedeemDayPass();
  const scan = async (p: DayPassView) => {
    try {
      await redeem.mutateAsync({ passId: p.id });
      notify.success(t("console.rest.visitors.passUsed"), {
        description: `${p.holderName} · ${p.venueName}`,
      });
    } catch (e) {
      notify.danger(t("console.rest.visitors.passFailed"), { description: errorText(e) });
    }
  };
  return (
    <Panel
      description={t("console.rest.visitors.passesDescription")}
      title={t("console.rest.visitors.passesToday")}
    >
      {canSell ? (
        <div className="mb-4">
          <DeskScanner />
        </div>
      ) : null}
      {venues.data?.length ? (
        <KpiStrip label={t("console.rest.visitors.passesToday")}>
          {venues.data.map((v) => (
            <MetricKpi
              key={v.id}
              detail={`${t("console.rest.visitors.sold", { n: v.sold })} · ${formatMoney(v.price)} · ${v.branchName}`}
              display={t("console.rest.visitors.left", { n: v.remaining })}
              label={v.name}
              tone={v.remaining === 0 ? "danger" : v.remaining <= 2 ? "warning" : undefined}
              value={v.remaining}
            />
          ))}
        </KpiStrip>
      ) : null}
      {passes.data?.length ? (
        <ul
          className="mt-4 divide-y divide-separator"
          aria-label={t("console.rest.visitors.passesSold")}
        >
          {passes.data.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-2 py-2">
              <span className="min-w-0 flex-1">
                <span className="font-medium">{p.holderName}</span>
                <span className="type-small block text-muted">
                  {p.venueName} · {p.orderNumber ?? t("console.rest.visitors.deskSale")} ·{" "}
                  {t("console.rest.visitors.soldBy", {
                    time: timeOf(p.soldAt),
                    name: p.soldByName,
                  })}
                </span>
              </span>
              <span className="type-small">
                {p.status === "used"
                  ? t("console.rest.visitors.used", { time: p.usedAt ? timeOf(p.usedAt) : "" })
                  : p.status === "void"
                    ? t("console.rest.visitors.void")
                    : t("console.rest.visitors.valid")}
              </span>
              {p.status === "valid" ? (
                <DayPassQrButton holderName={p.holderName} id={p.id} />
              ) : null}
              {canSell && p.status === "valid" ? (
                <Button
                  isPending={redeem.isPending}
                  size="sm"
                  variant="secondary"
                  onPress={() => void scan(p)}
                >
                  {t("console.rest.visitors.letIn")}
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState title={t("console.rest.visitors.noPasses")} />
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
  const t = useT();
  return (
    <OverlaySheet
      ariaLabel={t("console.rest.visitors.assignEscort")}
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
  const t = useT();
  const [busy, setBusy] = useState(false);
  return (
    <ResourceDrawer
      primary={{
        label: t("console.rest.visitors.assignEscort"),
        isDisabled: !pick,
        isPending: busy,
        onPress: () => {
          setBusy(true);
          void onPick(pick).finally(() => setBusy(false));
        },
      }}
      subtitle={`${visitor.name} · ${visitor.badge} · ${visitor.area}`}
      title={t("console.rest.visitors.assignStaffEscort")}
    >
      <p className="type-small mb-3 text-muted">{t("console.rest.visitors.escortHint")}</p>
      <Bound
        field={{
          name: "escort",
          label: t("console.rest.visitors.staffMember"),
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

const visitorFlowOf = (t: T) =>
  defineCreateFlow<VisitorValues, VisitorData>({
    id: "m9.visitor",
    resource: "visitors",
    tier: "drawer",
    module: "M9",
    title: t("console.rest.visitors.flow.title"),
    description: t("console.rest.visitors.flow.description"),
    submitLabel: t("console.rest.visitors.flow.submit"),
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
        title: t("console.rest.visitors.col.visitor"),
        fields: (d, v) => [
          {
            name: "name",
            label: t("console.rest.visitors.flow.name"),
            kind: "text",
            required: true,
            placeholder: t("console.rest.visitors.flow.namePlaceholder"),
            description: t("console.rest.visitors.badge", { badge: d.nextBadge }),
          },
          { name: "company", label: t("console.rest.visitors.flow.company"), kind: "text" },
          {
            name: "purpose",
            // ACA-1918: the help shows as the field description, not an "About Purpose" button, so
            // the dialog has one control named for Purpose (the help is one short sentence).
            label: t("console.rest.visitors.col.purpose"),
            description: t("help.field.visitor.purpose"),
            kind: "select",
            required: true,
            options: VISITOR_PURPOSES.map((p) => ({ id: p.code, label: p.label })),
          },
          {
            name: "hostName",
            label: t("console.rest.visitors.flow.host"),
            kind: "text",
            required: true,
          },
          {
            name: "area",
            label: t("console.rest.visitors.flow.area"),
            kind: "text",
            required: true,
            placeholder: t("console.rest.visitors.flow.areaPlaceholder"),
          },
          {
            name: "nearMinors",
            help: fieldHelp("visitor", "nearMinors"),
            label: t("console.rest.visitors.flow.nearMinors"),
            kind: "switch",
            description: purposeNearMinors(v.purpose as VisitorPurpose)
              ? t("console.rest.visitors.flow.nearMinorsUsual")
              : t("console.rest.visitors.flow.nearMinorsHint"),
          },
          {
            name: "escortUserId",
            help: fieldHelp("visitor", "escort"),
            label: t("console.rest.visitors.flow.escort"),
            kind: "select",
            options: d.escorts.map((e) => ({ id: e.userId, label: e.name })),
            hidden: (x) => !x.nearMinors && !purposeNearMinors(x.purpose as VisitorPurpose),
            description: t("console.rest.visitors.flow.escortHint"),
          },
        ],
        validate: (v): Record<string, string> =>
          /\d{5,}/.test(v.name.replace(/\s/g, ""))
            ? { name: t("console.rest.visitors.flow.nameOnly") }
            : {},
      },
    ],
  });

export function VisitorCreateRoute() {
  const t = useT();
  const visitorFlow = useMemo(() => visitorFlowOf(t), [t]);
  const log = useVisitorLog();
  const checkIn = useCheckInVisitor({ networkMode: "always" });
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
        notify.success(t("console.rest.visitors.signedIn", { name: r.name }), {
          description: r.flags.length
            ? t("console.rest.visitors.badgeNeedsEscort", { badge: r.badge })
            : t("console.rest.visitors.badge", { badge: r.badge }),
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

const dayPassFlowOf = (t: T) =>
  defineCreateFlow<PassValues, PassData>({
    id: "m9.day-pass",
    resource: "visitors",
    tier: "drawer",
    module: "M9",
    title: t("console.rest.visitors.pass.title"),
    description: t("console.rest.visitors.pass.description"),
    submitLabel: t("console.rest.visitors.pass.submit"),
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
        title: t("console.rest.visitors.pass.step"),
        fields: (d) => [
          {
            name: "venueId",
            label: t("console.rest.visitors.pass.venue"),
            kind: "select",
            required: true,
            wide: true,
            options: d.venues.map((v) => ({
              id: v.id,
              label: `${v.name} · ${formatMoney(v.price)} · ${t("console.rest.visitors.pass.leftToday", { n: v.remaining })}`,
            })),
          },
          {
            name: "validOn",
            label: t("console.rest.visitors.pass.validOn"),
            kind: "date",
            required: true,
          },
          {
            name: "holders",
            label: t("console.rest.visitors.pass.holders"),
            kind: "textarea",
            required: true,
            wide: true,
            description: t("console.rest.visitors.pass.holdersHint"),
          },
        ],
        validate: (v, d): Record<string, string> => {
          const n = namesOf(v.holders).length;
          const venue = d.venues.find((x) => x.id === v.venueId);
          if (!n) return { holders: t("console.rest.visitors.pass.error.none") };
          if (namesOf(v.holders).some((x) => /\d{5,}/.test(x.replace(/\s/g, ""))))
            return { holders: t("console.rest.visitors.pass.error.namesOnly") };
          if (venue && v.validOn === d.today && n > venue.remaining)
            return {
              holders: t("console.rest.visitors.pass.error.capacity", {
                n: venue.remaining,
                venue: venue.name,
              }),
            };
          return {};
        },
      },
      {
        id: "payment",
        title: t("console.rest.visitors.pass.payment"),
        fields: (d) => [
          {
            name: "payerUserId",
            label: t("console.rest.visitors.pass.chargeTo"),
            kind: "select",
            required: true,
            wide: true,
            options: [
              { id: WALK_IN, label: t("console.rest.visitors.pass.walkIn") },
              ...d.payers.map((p) => ({
                id: p.userId,
                label: t("console.rest.visitors.pass.familyAccount", { name: p.name }),
              })),
            ],
            description: t("console.rest.visitors.pass.chargeHint"),
          },
        ],
        summarize: (v, d) => {
          const venue = d.venues.find((x) => x.id === v.venueId);
          const n = namesOf(v.holders).length;
          return venue
            ? [
                {
                  label: t("console.rest.visitors.pass.passes"),
                  value: t("console.rest.visitors.pass.beforeTax", {
                    n,
                    price: formatMoney(venue.price),
                  }),
                },
                {
                  label: t("console.rest.visitors.pass.holders"),
                  value: namesOf(v.holders).join(", "),
                },
              ]
            : [];
        },
      },
    ],
  });

export function DayPassSaleRoute() {
  const t = useT();
  const dayPassFlow = useMemo(() => dayPassFlowOf(t), [t]);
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
        notify.success(t("console.rest.visitors.pass.soldToast", { count: r.passes.length }), {
          description: `${r.orderNumber} · ${formatMoney(r.total)}`,
        });
        return { to: "/front-desk/visitors" };
      }}
    />
  );
}
