import { newIdempotencyKey, type AdminAthleteDetail } from "@academorix/api";
import {
  useAdminAthletes,
  useApi,
  useStartThread,
  useUpsertGuardianLink,
} from "@academorix/api/react";
import { formatMoney, type Id, type Relationship } from "@academorix/domain";
import { Envelope, Link as LinkIcon } from "@gravity-ui/icons";
import { Button, Chip, Input, Label, TextArea, TextField, toast } from "@heroui/react";
import { useQueries } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";

import {
  errorMessage,
  ResourcePageHeader,
  ResourceTable,
  useResource,
  type ResourceColumn,
} from "../crud";
import { DrawerSection, OverlaySheet, ResourceDrawer, RouteDrawer } from "../drawer";
import { CreateFlow, defineCreateFlow } from "../flows";
import { plural } from "../labels";
import { ErrorNote, InitialsAvatar, RowsSkeleton, StatTile } from "../ui";
import {
  CHANNEL_LABEL,
  consentStatus,
  contactPreference,
  deriveHouseholds,
  type Household,
} from "./households";

/*
 * /families — Families & guardians (M2). Households are derived from the athlete read model
 * (children who share a guardian share a household): guardians, children, payer, balance,
 * contact preference and consent status; search + filters; a household drawer
 * (/families/:householdId — guardians in contact order, children, invoices, a messages
 * link); "Link a guardian" (/families/link — an existing guardian or a new person, onto a
 * child); and a bulk message that starts one private thread per household (delivered through
 * the notification center — families never see each other).
 */

const RELATIONSHIPS: readonly { id: Relationship; label: string }[] = [
  { id: "mother", label: "Mother" },
  { id: "father", label: "Father" },
  { id: "guardian", label: "Guardian" },
  { id: "other", label: "Other" },
];

const money = (m: Household["balance"]) => (m && m.amountMinor > 0 ? formatMoney(m) : "—");

/** Every household + the athlete details its columns need (contact preference, consents). */
function useHouseholds() {
  const api = useApi();
  const athletes = useAdminAthletes({ status: "all" });
  const households = useMemo(() => deriveHouseholds(athletes.data ?? []), [athletes.data]);
  const ids = useMemo(() => (athletes.data ?? []).map((r) => r.athlete.id), [athletes.data]);
  const details = useQueries({
    queries: ids.map((id) => ({
      queryKey: ["admin", "athlete", id],
      queryFn: () => api.adminAthlete(id),
      staleTime: 60_000,
    })),
  });
  const byId = useMemo(() => {
    const m = new Map<string, AdminAthleteDetail>();
    details.forEach((d, i) => d.data && m.set(ids[i]!, d.data));
    return m;
  }, [details, ids]);
  return {
    athletes,
    households,
    detailsFor: (h: Household) => h.children.map((c) => byId.get(c.athleteId)),
  };
}

export function FamiliesView() {
  const navigate = useNavigate();
  const { athletes, households, detailsFor } = useHouseholds();
  const [messaging, setMessaging] = useState<readonly Household[] | null>(null);

  const resource = useResource<Household>({
    noun: "household",
    plural: "households",
    module: "M2",
    list: {
      data: athletes.data ? households : undefined,
      isPending: athletes.isPending,
      isError: athletes.isError,
      error: athletes.error,
      refetch: () => void athletes.refetch(),
    },
  });

  const branches = useMemo(
    () => [...new Set(households.flatMap((h) => h.branches))].sort(),
    [households],
  );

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
        value: (h) => h.payers.map((p) => p.name).join(", ") || "—",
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
        value: (h) => contactPreference(detailsFor(h), h.guardians[0]?.userId) ?? "",
        cell: (h) =>
          contactPreference(detailsFor(h), h.guardians[0]?.userId) ?? (
            <span className="text-muted">…</span>
          ),
      },
      {
        id: "consents",
        header: "Consents",
        card: "status",
        value: (h) => consentStatus(detailsFor(h)).status,
        cell: (h) => {
          const c = consentStatus(detailsFor(h));
          if (c.status === "unknown") return <span className="text-muted">…</span>;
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
    [detailsFor],
  );

  const owing = households.filter((h) => (h.balance?.amountMinor ?? 0) > 0).length;
  const missingConsents = households.filter((h) => {
    const s = consentStatus(detailsFor(h)).status;
    return s === "partial" || s === "none";
  }).length;
  const guardianCount = new Set(households.flatMap((h) => h.guardians.map((g) => g.userId))).size;

  return (
    <div className="space-y-6">
      <ResourcePageHeader
        count={athletes.data ? households.length : null}
        description="Every household: its guardians, children, who pays, what's owed, how they like to be contacted and whether consents are in. Message families privately — one thread per household."
        module="M2"
        primary={{ label: "Link a guardian", module: "M2", onPress: () => void navigate("link") }}
        status="live"
        title="Families & guardians"
      />
      {athletes.isError ? (
        <ErrorNote error={athletes.error} onRetry={() => void athletes.refetch()} />
      ) : athletes.isPending ? (
        <RowsSkeleton label="Loading households" />
      ) : (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatTile label="Households" value={households.length} />
          <StatTile label="Guardians" value={guardianCount} />
          <StatTile label="With a balance" tone={owing ? "warning" : undefined} value={owing} />
          <StatTile
            label="Consents missing"
            tone={missingConsents ? "warning" : undefined}
            value={missingConsents}
          />
        </div>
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
            match: (h, v) => (h.balance?.amountMinor ?? 0) > 0 === (v === "owing"),
          },
          {
            id: "consents",
            label: "Consents",
            allLabel: "Any consents",
            options: [
              { id: "complete", label: "All given" },
              { id: "partial", label: "Some missing" },
              { id: "none", label: "None given" },
            ],
            match: (h, v) => consentStatus(detailsFor(h)).status === v,
          },
          ...(branches.length > 1
            ? [
                {
                  id: "branch",
                  label: "Branch",
                  allLabel: "All branches",
                  options: branches.map((b) => ({ id: b, label: b })),
                  match: (h: Household, v: string) => h.branches.includes(v),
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
        search={(h) => h.searchText}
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
  const { athletes, households, detailsFor } = useHouseholds();
  const [messaging, setMessaging] = useState<readonly Household[] | null>(null);
  const h = households.find((x) => x.id === householdId);
  const details = h ? detailsFor(h) : [];

  // Guardians in contact order (the primary is always 1), from the M2 guardian links.
  const ordered = useMemo(() => {
    if (!h) return [];
    return [...h.guardians]
      .map((g) => {
        const link = details.flatMap((d) => d?.guardians ?? []).find((x) => x.userId === g.userId);
        return { g, link };
      })
      .sort((a, b) => (a.link?.order ?? 99) - (b.link?.order ?? 99));
  }, [h, details]);

  return (
    <RouteDrawer ariaLabel={h?.name ?? "Household"} size="lg">
      {athletes.isError ? (
        <ResourceDrawer hideCancel title="Household">
          <ErrorNote error={athletes.error} onRetry={() => void athletes.refetch()} />
        </ResourceDrawer>
      ) : !h ? (
        <ResourceDrawer hideCancel title={athletes.isPending ? "Loading…" : "Household not found"}>
          {athletes.isPending ? (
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
                        {link
                          ? ` · prefers ${link.communication.channels.map((c) => CHANNEL_LABEL[c]).join(", ")}`
                          : ""}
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

            <DrawerSection title="Children">
              <ul className="divide-y divide-separator rounded-md border border-separator">
                {h.children.map((c, i) => {
                  const cons = consentStatus([details[i]]);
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
                      {cons.status !== "unknown" ? (
                        <Chip
                          color={cons.status === "complete" ? "success" : "warning"}
                          size="sm"
                          variant="soft"
                        >
                          <Chip.Label>
                            {cons.status === "complete"
                              ? "Consents in"
                              : `${cons.total - cons.granted} consent${cons.total - cons.granted === 1 ? "" : "s"} missing`}
                          </Chip.Label>
                        </Chip>
                      ) : null}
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
                    {h.payers.length ? (
                      <span className="type-small ms-1 font-normal text-muted">
                        · paid by {h.payers.map((p) => p.name).join(", ")}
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
      {households ? <MessageBody households={households} onClose={onClose} /> : null}
    </OverlaySheet>
  );
}

function MessageBody({
  households,
  onClose,
}: {
  households: readonly Household[];
  onClose: () => void;
}) {
  const start = useStartThread();
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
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
      toast.success(`Sent to ${plural(ok, "household")}`, {
        description: "One private thread each.",
      });
    if (failed.length)
      toast.danger(`${plural(failed.length, "household")} not sent`, {
        description: failed.join("\n"),
      });
    if (!failed.length) onClose();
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
      <div className="space-y-4">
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
      </div>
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
              "Pick an existing guardian (a sibling's parent, say) instead of inviting someone new.",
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
  const { households, athletes } = useHouseholds();
  const [params] = useSearchParams();
  const upsert = useUpsertGuardianLink();
  const householdId = params.get("household");
  const data: LinkData | undefined = athletes.data
    ? { households, household: households.find((h) => h.id === householdId) ?? null }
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
        toast.success("Guardian linked", {
          description: `${r.user.firstName} ${r.user.lastName}`,
        });
        return { to: householdId ? `/families/${householdId}` : "/families" };
      }}
    />
  );
}
