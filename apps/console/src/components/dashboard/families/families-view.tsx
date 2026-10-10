import { newIdempotencyKey, type AdminHouseholdQuery } from "@academorix/api";
import {
  queryKeys,
  useApi,
  useStartThread,
  useTenantContext,
  useUpsertGuardianLink,
} from "@academorix/api/react";
import { formatMoney, type Id, type Relationship } from "@academorix/domain";
import { Envelope, Link as LinkIcon, Megaphone } from "@gravity-ui/icons";
import { Chip, Input, Label, TextArea, TextField } from "@heroui/react";
import { useQueries } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";

import { useT } from "@/lib/i18n";
import { notify } from "@/components/platform/notify";

import {
  errorMessage,
  ResourcePageHeader,
  ResourceTable,
  useResource,
  type ResourceColumn,
} from "../crud";
import {
  DrawerSection,
  OverlayForm,
  OverlaySheet,
  ResourceDrawer,
  RouteDrawer,
  useOverlayLayer,
} from "../drawer";
import { ALL } from "../filters";
import { CreateFlow, defineCreateFlow } from "../flows";
import { plural } from "../labels";
import { filterToggle, KpiStrip, KpiStripSkeleton, MetricKpi } from "../analytics";
import {
  MarketingConsentCard,
  useMarketingOpen,
  useSendMarketingMessage,
} from "../marketing/household-marketing";
import { ErrorNote, InitialsAvatar, RowsSkeleton } from "../ui";
import { CHANNEL_LABEL, contactLabel, useAllHouseholds, type Household } from "./households";

/*
 * /families — Families & guardians (M2). One households read (`adminHouseholds`, people
 * service): guardians, children, payer, balance, contact preference and consent status;
 * search + filters (Branch, Balance "owes money" and Consents "missing" run server-side); a
 * household drawer (/families/:householdId — guardians in contact order, children, invoices, a
 * messages link); "Link a guardian" (/families/link — an existing guardian or a new person,
 * onto a child); and a bulk message that starts one private thread per household (delivered
 * through the notification center — families never see each other).
 */

const RELATIONSHIPS: readonly { id: Relationship; label: string }[] = [
  { id: "mother", label: "Mother" },
  { id: "father", label: "Father" },
  { id: "grandparent", label: "Grandparent" },
  { id: "guardian", label: "Legal guardian" },
  { id: "other_relative", label: "Other relative" },
  { id: "carer", label: "Carer" },
  { id: "other", label: "Other" },
];

const money = (m: Household["balance"]) => (m && m.amountMinor > 0 ? formatMoney(m) : "—");

const payers = (h: Household) => h.guardians.filter((g) => g.isPayer);

const searchText = (h: Household) =>
  [
    ...h.guardians.flatMap((g) => [g.name, g.email, g.phone ?? ""]),
    ...h.children.map((c) => c.name),
  ]
    .join(" ")
    .toLowerCase();

interface Filters {
  branch: string;
  balance: string;
  consents: string;
}
const NO_FILTERS: Filters = { branch: ALL, balance: ALL, consents: ALL };

/** The filters the households read runs server-side; the rest narrow on the client. */
function toQuery(f: Filters): Omit<AdminHouseholdQuery, "cursor" | "limit"> {
  const q: Omit<AdminHouseholdQuery, "cursor" | "limit"> = {};
  if (f.branch !== ALL) q.branchScopeId = f.branch as Id<"scope">;
  if (f.balance === "owing") q.owing = true;
  if (f.consents === "partial" || f.consents === "none" || f.consents === "missing")
    q.missingConsents = true;
  return q;
}

export function FamiliesView() {
  const navigate = useNavigate();
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const setFilter = (k: keyof Filters) => (v: string) => setFilters((f) => ({ ...f, [k]: v }));
  // Every household (stat tiles, branch options) and the filtered list — the same request
  // (and cache entry) while no server-side filter is set.
  const all = useAllHouseholds();
  const list = useAllHouseholds(toQuery(filters));
  const households = useMemo(() => all.data ?? [], [all.data]);
  const [messaging, setMessaging] = useState<readonly Household[] | null>(null);

  const resource = useResource<Household>({
    noun: "household",
    plural: "households",
    module: "M2",
    list,
  });

  const tenant = useTenantContext();
  const branches = useMemo(() => {
    const present = new Set(households.flatMap((h) => h.branchScopeIds as readonly string[]));
    return (tenant.data?.branches ?? [])
      .filter((b) => present.has(b.scopeId))
      .map((b) => ({ id: b.scopeId as string, label: b.name }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [households, tenant.data]);

  const columns = useMemo<ResourceColumn<Household>[]>(
    () => [
      {
        id: "household",
        header: "Household",
        isPrimary: true,
        value: (h) => h.name,
        sortable: true,
        cell: (h) => (
          <span className="flex min-w-0 items-center gap-2.5">
            <InitialsAvatar className="size-8" text={h.name.slice(0, 2).toUpperCase()} />
            <span className="min-w-0">
              <span className="block truncate font-semibold">{h.name}</span>
              <span className="type-small block truncate text-muted">
                {h.branches.join(", ") || "No branch"}
              </span>
            </span>
          </span>
        ),
      },
      {
        id: "guardians",
        header: "Guardians",
        card: "subtitle",
        value: (h) => h.guardians.map((g) => g.name).join(", "),
      },
      {
        id: "children",
        header: "Children",
        card: "field",
        value: (h) => h.children.map((c) => c.firstName).join(", "),
      },
      {
        id: "payer",
        header: "Payer",
        card: "field",
        value: (h) =>
          payers(h)
            .map((p) => p.name)
            .join(", ") || "—",
      },
      {
        id: "balance",
        header: "Balance",
        align: "end",
        sortable: true,
        card: "field",
        value: (h) => h.balance?.amountMinor ?? 0,
        cell: (h) => (
          <span
            className={
              h.balance?.amountMinor ? "font-semibold text-danger tabular-nums" : "text-muted"
            }
          >
            {money(h.balance)}
          </span>
        ),
      },
      {
        id: "contact",
        header: "Contact preference",
        card: "field",
        value: (h) => contactLabel(h.contactPreference) ?? "—",
      },
      {
        id: "consents",
        header: "Consents",
        card: "status",
        value: (h) => h.consents.status,
        cell: (h) => {
          const c = h.consents;
          return (
            <Chip
              color={
                c.status === "complete" ? "success" : c.status === "none" ? "danger" : "warning"
              }
              size="sm"
              variant="soft"
            >
              <Chip.Label className="whitespace-nowrap">
                {c.status === "complete" ? "All given" : `${c.total - c.granted} missing`}
              </Chip.Label>
            </Chip>
          );
        },
      },
    ],
    [],
  );

  const owing = households.filter((h) => (h.balance?.amountMinor ?? 0) > 0).length;
  const missingConsents = households.filter((h) => h.consents.status !== "complete").length;
  const guardianCount = new Set(households.flatMap((h) => h.guardians.map((g) => g.userId))).size;

  return (
    <div className="space-y-6">
      <ResourcePageHeader
        count={all.data ? households.length : null}
        description="Every household: its guardians, children, who pays, what's owed, how they like to be contacted and whether consents are in. Message families privately — one thread per household."
        module="M2"
        primary={{ label: "Link a guardian", module: "M2", onPress: () => void navigate("link") }}
        status="live"
        title="Families & guardians"
      />
      {all.isError ? (
        <ErrorNote error={all.error} onRetry={all.refetch} />
      ) : all.isPending ? (
        <KpiStripSkeleton count={4} label="Household figures" />
      ) : (
        <KpiStrip label="Household figures">
          <MetricKpi
            label="Households"
            value={households.length}
            onPress={() => setFilters(NO_FILTERS)}
            isActive={filters.balance === ALL && filters.consents === ALL}
          />
          <MetricKpi label="Guardians" value={guardianCount} />
          <MetricKpi
            label="With a balance"
            tone={owing ? "warning" : undefined}
            value={owing}
            {...filterToggle(filters.balance, setFilter("balance"))("owing")}
          />
          <MetricKpi
            label="Consents missing"
            tone={missingConsents ? "warning" : undefined}
            value={missingConsents}
            {...filterToggle(filters.consents, setFilter("consents"))("missing")}
          />
        </KpiStrip>
      )}
      <ResourceTable<Household>
        ariaLabel="Households"
        bulkActions={[
          {
            id: "message",
            label: "Message",
            icon: <Envelope aria-hidden className="size-4" />,
            onAction: (rows) => setMessaging(rows),
          },
        ]}
        columns={columns}
        csvFilename="households"
        empty={{
          title: "No families yet",
          description: "Households appear as athletes are registered with their guardians.",
          pictogram: "guardian",
        }}
        filters={[
          {
            id: "balance",
            label: "Balance",
            allLabel: "Any balance",
            options: [
              { id: "owing", label: "Owes money" },
              { id: "clear", label: "Nothing owed" },
            ],
            // "Owes money" is the server's `owing`; "Nothing owed" narrows here.
            value: filters.balance,
            onChange: setFilter("balance"),
            match: (h, v) => (h.balance?.amountMinor ?? 0) > 0 === (v === "owing"),
          },
          {
            id: "consents",
            label: "Consents",
            allLabel: "Any consents",
            options: [
              { id: "missing", label: "Any missing" },
              { id: "complete", label: "All given" },
              { id: "partial", label: "Some missing" },
              { id: "none", label: "None given" },
            ],
            // "Some missing" / "None given" ask the server for `missingConsents`.
            value: filters.consents,
            onChange: setFilter("consents"),
            match: (h, v) =>
              v === "missing" ? h.consents.status !== "complete" : h.consents.status === v,
          },
          ...(branches.length > 1
            ? [
                {
                  id: "branch",
                  label: "Branch",
                  allLabel: "All branches",
                  options: branches,
                  value: filters.branch,
                  onChange: setFilter("branch"),
                },
              ]
            : []),
        ]}
        getRowId={(h) => h.id}
        resource={resource}
        rowActions={[
          {
            id: "message",
            label: "Message household",
            onAction: (h) => setMessaging([h]),
          },
        ]}
        search={searchText}
        searchPlaceholder="Guardian, child, email or phone"
        onView={(h) => void navigate(h.id)}
      />
      <MessageHouseholds households={messaging} onClose={() => setMessaging(null)} />
    </div>
  );
}

// --- household drawer ---------------------------------------------------------------------------

export function HouseholdRoute() {
  const { householdId } = useParams();
  const navigate = useNavigate();
  const api = useApi();
  const households = useAllHouseholds();
  const [messaging, setMessaging] = useState<readonly Household[] | null>(null);
  const h = households.data?.find((x) => x.id === householdId);
  const t = useT();
  // Marketing (spec 048): single send + consent capture, only for roles that open /marketing.
  const sendMarketing = useSendMarketingMessage();
  const marketingOpen = useMarketingOpen();

  // Contact order, pick-up and custody notes live on each child's guardian links: this one
  // household's children only (the list itself needs no per-athlete reads).
  const details = useQueries({
    queries: (h?.children ?? []).map((c) => ({
      queryKey: queryKeys.adminAthlete(c.athleteId),
      queryFn: () => api.adminAthlete(c.athleteId),
    })),
  });
  const links = details.flatMap((d) => d.data?.guardians ?? []);

  // Guardians in contact order (the primary is always 1), from the M2 guardian links.
  const ordered = (h?.guardians ?? [])
    .map((g) => ({ g, link: links.find((x) => x.userId === g.userId) }))
    .sort((a, b) => (a.link?.order ?? 99) - (b.link?.order ?? 99));

  return (
    <RouteDrawer ariaLabel={h?.name ?? "Household"} size="lg">
      {households.isError ? (
        <ResourceDrawer hideCancel title="Household">
          <ErrorNote error={households.error} onRetry={households.refetch} />
        </ResourceDrawer>
      ) : !h ? (
        <ResourceDrawer
          hideCancel
          title={households.isPending ? "Loading…" : "Household not found"}
        >
          {households.isPending ? (
            <RowsSkeleton label="Loading household" rows={4} />
          ) : (
            <p className="type-small text-muted">
              This household isn&apos;t in your scope any more.
            </p>
          )}
        </ResourceDrawer>
      ) : (
        <ResourceDrawer
          cancelLabel="Close"
          meta={
            <>
              <Chip size="sm" variant="soft">
                <Chip.Label>{plural(h.children.length, "child", "children")}</Chip.Label>
              </Chip>
              <Chip size="sm" variant="soft">
                <Chip.Label>{plural(h.guardians.length, "guardian")}</Chip.Label>
              </Chip>
              {h.balance?.amountMinor ? (
                <Chip color="danger" size="sm" variant="soft">
                  <Chip.Label>Owes {money(h.balance)}</Chip.Label>
                </Chip>
              ) : null}
            </>
          }
          primary={{
            label: "Message household",
            onPress: () => setMessaging([h]),
          }}
          secondary={[
            {
              label: "Link a guardian",
              icon: <LinkIcon aria-hidden className="size-4" />,
              onPress: () => void navigate(`/families/link?household=${h.id}`),
            },
            ...(sendMarketing
              ? [
                  {
                    label: t("marketing.household.send"),
                    icon: <Megaphone aria-hidden className="size-4" />,
                    onPress: () =>
                      sendMarketing({
                        name: h.name,
                        guardianUserIds: h.guardians.map((g) => g.userId),
                      }),
                  },
                ]
              : []),
          ]}
          subtitle={h.branches.join(", ")}
          title={h.name}
        >
          <div className="space-y-6">
            <DrawerSection
              action={
                <Link
                  className="inline-flex items-center gap-1 text-sm font-medium text-link"
                  to={`/families/link?household=${h.id}`}
                >
                  <LinkIcon aria-hidden className="size-3.5" />
                  Link a guardian
                </Link>
              }
              title="Guardians · contact order"
            >
              <ol className="divide-y divide-separator rounded-md border border-separator">
                {ordered.map(({ g, link }, i) => (
                  <li key={g.userId} className="flex items-start gap-3 p-3">
                    <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full bg-surface-secondary text-xs font-semibold tabular-nums">
                      {link?.order ?? i + 1}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold">{g.name}</span>
                        {g.isPrimary ? (
                          <Chip size="sm" variant="soft">
                            <Chip.Label>Primary</Chip.Label>
                          </Chip>
                        ) : null}
                        {g.isPayer ? (
                          <Chip color="accent" size="sm" variant="soft">
                            <Chip.Label>Payer</Chip.Label>
                          </Chip>
                        ) : null}
                      </span>
                      <span className="type-small block text-muted [overflow-wrap:anywhere]">
                        {[g.email, g.phone].filter(Boolean).join(" · ")}
                      </span>
                      <span className="type-small block text-muted">
                        {g.relationships
                          .map(
                            (r) =>
                              `${RELATIONSHIPS.find((x) => x.id === r.relationship)?.label ?? r.relationship} of ${h.children.find((c) => c.athleteId === r.athleteId)?.firstName ?? "—"}`,
                          )
                          .join(" · ")}
                        {` · prefers ${(link?.communication ?? g.communication).channels.map((c) => CHANNEL_LABEL[c]).join(", ")}`}
                        {link && !link.canPickUp ? " · can't collect" : ""}
                      </span>
                      {link?.custodyNote ? (
                        <span className="type-small mt-1 block rounded-sm bg-warning-soft px-2 py-1 text-warning-soft-foreground">
                          {link.custodyNote}
                        </span>
                      ) : null}
                    </span>
                  </li>
                ))}
              </ol>
            </DrawerSection>

            {marketingOpen ? (
              <DrawerSection title={t("marketing.household.consentTitle")}>
                <p className="type-small text-muted">{t("marketing.household.consentHint")}</p>
                <div className="space-y-3">
                  {ordered.map(({ g }) => (
                    <MarketingConsentCard key={g.userId} name={g.name} userId={g.userId} />
                  ))}
                </div>
              </DrawerSection>
            ) : null}

            <DrawerSection title="Children">
              <ul className="divide-y divide-separator rounded-md border border-separator">
                {h.children.map((c) => {
                  const missing = Object.values(c.consents).filter((given) => !given).length;
                  return (
                    <li key={c.athleteId} className="flex items-center gap-3 p-3">
                      <span className="min-w-0 flex-1">
                        <Link className="font-semibold text-link" to={`/athletes/${c.athleteId}`}>
                          {c.name}
                        </Link>
                        <span className="type-small block text-muted">
                          {c.age} · {c.teams || "No team"}
                        </span>
                      </span>
                      <Chip color={missing ? "warning" : "success"} size="sm" variant="soft">
                        <Chip.Label>
                          {missing
                            ? `${missing} consent${missing === 1 ? "" : "s"} missing`
                            : "Consents in"}
                        </Chip.Label>
                      </Chip>
                    </li>
                  );
                })}
              </ul>
            </DrawerSection>

            <DrawerSection
              action={
                <Link className="text-sm font-medium text-link" to="/finance">
                  All invoices
                </Link>
              }
              title="Invoices"
            >
              <ul className="divide-y divide-separator rounded-md border border-separator">
                {h.children.map((c) => (
                  <li
                    key={c.athleteId}
                    className="flex items-center justify-between gap-3 p-3 text-sm"
                  >
                    <span>{c.firstName}</span>
                    <span
                      className={
                        c.balance?.amountMinor
                          ? "font-semibold text-danger tabular-nums"
                          : "text-muted"
                      }
                    >
                      {c.balance?.amountMinor ? `${money(c.balance)} owed` : "Nothing owed"}
                    </span>
                  </li>
                ))}
                <li className="flex items-center justify-between gap-3 bg-surface-secondary p-3 text-sm font-semibold">
                  <span>
                    Household
                    {payers(h).length ? (
                      <span className="type-small ms-1 font-normal text-muted">
                        · paid by{" "}
                        {payers(h)
                          .map((p) => p.name)
                          .join(", ")}
                      </span>
                    ) : null}
                  </span>
                  <span className="tabular-nums">{money(h.balance)}</span>
                </li>
              </ul>
            </DrawerSection>

            <DrawerSection title="Messages">
              <p className="type-small text-muted">
                Conversations with this family live in Messages — one private thread per household.
              </p>
              <Link className="text-sm font-medium text-link" to="/messages">
                Open Messages
              </Link>
            </DrawerSection>
          </div>
        </ResourceDrawer>
      )}
      <MessageHouseholds households={messaging} onClose={() => setMessaging(null)} />
    </RouteDrawer>
  );
}

// --- bulk message ---------------------------------------------------------------------------------

/**
 * One private thread per household with its guardians (never one thread across families),
 * about its eldest child. Messaging delivers each through the notification center (in-app,
 * then the guardian's channels and quiet hours).
 */
function MessageHouseholds({
  households,
  onClose,
}: {
  households: readonly Household[] | null;
  onClose: () => void;
}) {
  return (
    <OverlaySheet
      ariaLabel="Message households"
      isOpen={households !== null}
      size="md"
      onOpenChange={(o) => !o && onClose()}
    >
      {households ? <MessageBody households={households} /> : null}
    </OverlaySheet>
  );
}

function MessageBody({ households }: { households: readonly Household[] }) {
  const start = useStartThread();
  const layer = useOverlayLayer();
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  // A drafted message: closing asks before discarding it.
  const isDirty = subject.trim() !== "" || body.trim() !== "";
  const [busy, setBusy] = useState(false);
  const recipients = households.reduce((n, h) => n + h.guardians.length, 0);

  const send = async () => {
    setBusy(true);
    let ok = 0;
    const failed: string[] = [];
    for (const h of households) {
      try {
        await start.mutateAsync({
          idempotencyKey: newIdempotencyKey(),
          subject: subject.trim(),
          body: body.trim(),
          userIds: h.guardians.map((g) => g.userId as Id<"user">),
          athleteId: (h.children[0]?.athleteId ?? null) as Id<"athlete"> | null,
        });
        ok += 1;
      } catch (e) {
        failed.push(`${h.name}: ${errorMessage(e)}`);
      }
    }
    setBusy(false);
    if (ok)
      notify.success(`Sent to ${plural(ok, "household")}`, {
        description: "One private thread each.",
      });
    if (failed.length)
      notify.danger(`${plural(failed.length, "household")} not sent`, {
        description: failed.join("\n"),
      });
    // All sent: close without the discard prompt.
    if (!failed.length) layer.forceClose();
  };

  return (
    <ResourceDrawer
      primary={
        {
          label: busy ? "Sending…" : `Send to ${plural(households.length, "household")}`,
          onPress: () => void send(),
          isDisabled: busy || !subject.trim() || !body.trim(),
        } as never
      }
      subtitle={`${plural(recipients, "guardian")} · one private thread per household`}
      title={households.length === 1 ? `Message ${households[0]!.name}` : "Message households"}
    >
      {/* Sending is the footer button only — Enter in the subject never sends. */}
      <OverlayForm
        className="space-y-4"
        id="families-message"
        isDirty={isDirty}
        onSubmit={() => undefined}
      >
        <TextField isRequired value={subject} onChange={setSubject}>
          <Label>Subject</Label>
          <Input maxLength={120} placeholder="Kit collection this Saturday" />
        </TextField>
        <TextField isRequired value={body} onChange={setBody}>
          <Label>Message</Label>
          <TextArea maxLength={2000} rows={6} />
        </TextField>
        <p className="type-small text-muted">
          Delivered in the app and by each guardian&apos;s preferred channels, respecting their
          quiet hours. Families never see each other.
        </p>
      </OverlayForm>
    </ResourceDrawer>
  );
}

// --- link a guardian ----------------------------------------------------------------------------

interface LinkValues extends Record<string, unknown> {
  athleteId: string | null;
  existing: boolean;
  guardianUserId: string | null;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  relationship: Relationship | null;
  isPrimary: boolean;
  canPickUp: boolean;
  idempotencyKey: string;
}

interface LinkData {
  households: readonly Household[];
  household: Household | null;
}

const linkFlow = defineCreateFlow<LinkValues, LinkData>({
  id: "families.guardian.link",
  resource: "athletes",
  tier: "drawer",
  module: "M2",
  title: "Link a guardian",
  description: "Add someone who already has an account, or invite a new guardian by email.",
  submitLabel: "Link guardian",
  review: false,
  draft: false,
  initialValues: (d) => ({
    athleteId: d.household?.children.length === 1 ? d.household.children[0]!.athleteId : null,
    existing: true,
    guardianUserId: null,
    firstName: "",
    lastName: "",
    email: "",
    phone: "",
    relationship: null,
    isPrimary: false,
    canPickUp: true,
    idempotencyKey: newIdempotencyKey(),
  }),
  steps: [
    {
      id: "guardian",
      title: "Guardian",
      fields: (d) => {
        const kids = d.household ? [d.household] : d.households;
        const children = kids.flatMap((h) =>
          h.children.map((c) => ({ id: c.athleteId, label: c.name, group: h.name })),
        );
        const guardians = [
          ...new Map(
            d.households.flatMap((h) =>
              h.guardians.map(
                (g) => [g.userId, { id: g.userId, label: g.name, group: h.name }] as const,
              ),
            ),
          ).values(),
        ];
        return [
          { name: "athleteId", label: "Child", kind: "select", required: true, options: children },
          {
            name: "existing",
            label: "They already have an account here",
            kind: "switch",
            description:
              "Pick an existing guardian (a sibling's guardian, say) instead of inviting someone new.",
          },
          {
            name: "guardianUserId",
            label: "Guardian",
            kind: "select",
            required: true,
            options: guardians,
            hidden: (v) => !v.existing,
          },
          {
            name: "firstName",
            label: "First name",
            kind: "text",
            required: true,
            hidden: (v) => Boolean(v.existing),
          },
          {
            name: "lastName",
            label: "Last name",
            kind: "text",
            required: true,
            hidden: (v) => Boolean(v.existing),
          },
          {
            name: "email",
            label: "Email",
            kind: "email",
            required: true,
            hidden: (v) => Boolean(v.existing),
          },
          { name: "phone", label: "Phone", kind: "phone", hidden: (v) => Boolean(v.existing) },
          {
            name: "relationship",
            label: "Relationship",
            kind: "select",
            required: true,
            options: RELATIONSHIPS,
          },
          { name: "isPrimary", label: "Primary guardian (called first)", kind: "switch" },
          { name: "canPickUp", label: "May collect the child from sessions", kind: "switch" },
        ];
      },
      validate: (v): Record<string, string> => {
        const e: Record<string, string> = {};
        if (!v.athleteId) e.athleteId = "Choose the child.";
        if (!v.relationship) e.relationship = "Choose the relationship.";
        if (v.existing && !v.guardianUserId) e.guardianUserId = "Choose the guardian.";
        if (!v.existing) {
          if (!v.firstName.trim()) e.firstName = "Enter a first name.";
          if (!v.lastName.trim()) e.lastName = "Enter a last name.";
          if (!/^\S+@\S+\.\S+$/.test(v.email.trim())) e.email = "Enter a valid email.";
        }
        return e;
      },
    },
  ],
});

export function LinkGuardianRoute() {
  const households = useAllHouseholds();
  const [params] = useSearchParams();
  const upsert = useUpsertGuardianLink();
  const householdId = params.get("household");
  const data: LinkData | undefined = households.data
    ? {
        households: households.data,
        household: households.data.find((h) => h.id === householdId) ?? null,
      }
    : undefined;
  return (
    <CreateFlow
      data={data}
      draftScope={householdId ?? "any"}
      flow={linkFlow}
      onSubmit={async (v) => {
        const r = await upsert.mutateAsync({
          idempotencyKey: v.idempotencyKey,
          athleteId: v.athleteId as Id<"athlete">,
          guardian: v.existing
            ? { userId: v.guardianUserId as Id<"user"> }
            : {
                firstName: v.firstName.trim(),
                lastName: v.lastName.trim(),
                email: v.email.trim(),
                phone: v.phone.trim() || null,
              },
          relationship: v.relationship as Relationship,
          isPrimary: v.isPrimary,
          canPickUp: v.canPickUp,
        });
        notify.success("Guardian linked", {
          description: `${r.user.firstName} ${r.user.lastName}`,
        });
        return { to: householdId ? `/families/${householdId}` : "/families" };
      }}
    />
  );
}
