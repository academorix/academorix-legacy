import {
  newIdempotencyKey,
  type AdminAthleteDetail,
  type AdminHouseholdQuery,
  type GuardianView,
} from "@academorix/api";
import {
  queryKeys,
  useApi,
  useStartThread,
  useTenantContext,
  useUpsertGuardianLink,
} from "@academorix/api/react";
import { formatMoney, type Id, type Relationship } from "@academorix/domain";
import {
  ArrowUpFromLine,
  CircleCheck,
  CircleExclamation,
  CircleXmark,
  Envelope,
  Eye,
  Link as LinkIcon,
  Megaphone,
} from "@gravity-ui/icons";
import { Chip, Input, Label, TextArea, TextField } from "@heroui/react";
import { PersonAvatar } from "@academorix/ui/web";
import { useQueries } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";

import type { Translate } from "@academorix/i18n";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";

import { useActionRunner, useDeclareActions, type ActionDef } from "@/components/platform/actions";
import { useOpenRecord } from "@/components/platform/records/use-open-record";
import { useIsTeamScoped } from "@/functions/access.function";
import { useT } from "@/components/i18n/i18n";

import { fieldHelp } from "../help/registry";
import { notify } from "@/components/platform/notify";

import {
  errorMessage,
  ResourcePageHeader,
  ResourceTable,
  useResource,
  type ResourceColumn,
  ShortcutButton,
} from "../crud";
import {
  DrawerSection,
  OverlayForm,
  OverlaySheet,
  RecordPagerControl,
  ResourceDrawer,
  RouteDrawer,
  StackedDrawer,
  useOverlayLayer,
  useRouteRecordMove,
  useStackedOverlay,
} from "../drawer";
import { ALL } from "../filters";
import { CreateFlow, defineCreateFlow } from "../flows";
import { filterToggle, KpiStrip, KpiStripSkeleton, MetricKpi } from "../analytics";
import { moneyTotals } from "../labels";
import {
  MarketingConsentCard,
  useMarketingOpen,
  useSendMarketingMessage,
} from "../marketing/household-marketing";
import { GUARDIAN_STACK_ID, GuardianProfile, guardianName } from "../athletes/guardian-360";
import { useAllowed } from "../athletes/use-allowed";
import { ErrorNote, RowsSkeleton } from "../ui";
import { CHANNEL_LABEL, contactLabel, useAllHouseholds, type Household } from "./households";
import { Notice } from "@/components/platform";
import { StatusChip } from "@/components/platform/status";
import { useAllOfLevel } from "@academorix/tenancy";

/*
 * /families — Families & guardians (M2). One households read (`adminHouseholds`, people
 * service): guardians, children, payer, balance, contact preference and consent status;
 * search + filters (Branch, Balance "owes money" and Consents "missing" run server-side); a
 * household drawer (/people/guardians/:householdId — guardians in contact order, children, invoices, a
 * messages link); "Link a guardian" (/people/guardians/link — an existing guardian or a new person,
 * onto a child); and a bulk message that starts one private thread per household (delivered
 * through the notification center — families never see each other).
 */

type T = Translate<AcademorixMessageKey>;

const RELATIONSHIPS: readonly { id: Relationship; label: AcademorixMessageKey }[] = [
  { id: "mother", label: "console.athletes.relationship.mother" },
  { id: "father", label: "console.athletes.relationship.father" },
  { id: "grandparent", label: "console.athletes.relationship.grandparent" },
  { id: "guardian", label: "console.athletes.relationship.guardian" },
  { id: "other_relative", label: "console.athletes.relationship.otherRelative" },
  { id: "carer", label: "console.athletes.relationship.carer" },
  { id: "other", label: "console.athletes.relationship.other" },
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
  const t = useT();
  const allOf = useAllOfLevel();
  const canLink = useAllowed("guardians", "create");
  const navigate = useNavigate();
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const setFilter = (k: keyof Filters) => (v: string) => setFilters((f) => ({ ...f, [k]: v }));
  // Every household (stat tiles, branch options) and the filtered list — the same request
  // (and cache entry) while no server-side filter is set.
  const all = useAllHouseholds();
  const list = useAllHouseholds(toQuery(filters));
  const households = useMemo(() => all.data ?? [], [all.data]);
  const [messaging, setMessaging] = useState<readonly Household[] | null>(null);

  // `?open=<usr_…>` (a GRD-… link, ⌘K, a QR code): the guardian's household, with their
  // Guardian 360 stacked over it (12.28). Not in any household here → "not in this list".
  const guardianRows = useMemo(
    () =>
      all.data
        ? households.flatMap((h) =>
            h.guardians.map((g) => ({ userId: g.userId as string, householdId: h.id as string })),
          )
        : null,
    [all.data, households],
  );
  const [, setOpenGuardian, openedGuardian] = useOpenRecord(guardianRows, (r) => r.userId);
  useEffect(() => {
    if (!openedGuardian) return;
    setOpenGuardian(null);
    void navigate(
      `/people/guardians/${encodeURIComponent(openedGuardian.householdId)}?guardian=${encodeURIComponent(openedGuardian.userId)}`,
      { replace: true },
    );
  }, [openedGuardian, navigate, setOpenGuardian]);

  const resource = useResource<Household>({
    noun: t("console.athletes.families.noun"),
    plural: t("console.athletes.families.nounPlural"),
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
        header: t("console.athletes.families.household"),
        group: (h) => h.branches[0] ?? "",
        isPrimary: true,
        value: (h) => h.name,
        sortable: true,
        cell: (h) => (
          <span className="flex min-w-0 items-center gap-2.5">
            {/* A family is its people (CTO, 27 Nov): the paying guardian's face, never letters. */}
            <PersonAvatar
              decorative
              kind="guardian"
              name={h.name}
              publicId={(payers(h)[0] ?? h.guardians[0])?.userId ?? h.id}
              size="sm"
            />
            <span className="min-w-0">
              <span className="block truncate font-semibold">{h.name}</span>
              <span className="type-small block truncate text-muted">
                {h.branches.join(", ") || t("console.athletes.families.noBranch")}
              </span>
            </span>
          </span>
        ),
      },
      {
        id: "guardians",
        header: t("console.athletes.profile.tab.guardians"),
        card: "subtitle",
        value: (h) => h.guardians.map((g) => g.name).join(", "),
      },
      {
        id: "children",
        header: t("console.athletes.families.children"),
        card: "field",
        value: (h) => h.children.map((c) => c.firstName).join(", "),
      },
      {
        id: "payer",
        header: t("console.athletes.families.payer"),
        card: "field",
        value: (h) =>
          payers(h)
            .map((p) => p.name)
            .join(", ") || "—",
      },
      {
        id: "balance",
        header: t("console.athletes.profile.billing.balance"),
        align: "end",
        sortable: true,
        card: "field",
        group: (h) =>
          (h.balance?.amountMinor ?? 0) > 0
            ? t("console.athletes.families.owesMoney")
            : t("console.athletes.families.nothingOwed"),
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
        header: t("console.athletes.families.contactPreference"),
        card: "field",
        value: (h) => contactLabel(t, h.contactPreference) ?? "—",
      },
      {
        id: "consents",
        header: t("console.athletes.profile.tab.consents"),
        card: "status",
        group: (h) =>
          h.consents.status === "complete"
            ? t("console.athletes.families.allGiven")
            : h.consents.status === "none"
              ? t("console.athletes.families.noneGiven")
              : t("console.athletes.families.someMissing"),
        value: (h) => h.consents.status,
        cell: (h) => {
          const c = h.consents;
          // ACA-2584: only a guardian's own yes is "given"; a paper form on file still counts as
          // missing (the guardian hasn't answered) and is shown apart, never added to it.
          const onPaper = c.paper + c.paperLegacy;
          // Tone + icon + word, so a missing consent never reads by colour alone (S7). Kept on
          // one line ("2 missing" never breaks inside the chip).
          return (
            <span className="inline-flex items-center gap-2 whitespace-nowrap">
              <StatusChip
                icon={
                  c.status === "complete"
                    ? CircleCheck
                    : c.status === "none"
                      ? CircleXmark
                      : CircleExclamation
                }
                label={
                  c.status === "complete"
                    ? t("console.athletes.families.allGiven")
                    : t("console.athletes.families.nMissing", { count: c.total - c.granted })
                }
                tone={
                  c.status === "complete" ? "success" : c.status === "none" ? "danger" : "warning"
                }
              />
              {onPaper > 0 ? (
                <span className="type-small text-muted">
                  {t("console.athletes.families.onPaperCount", { count: onPaper })}
                </span>
              ) : null}
            </span>
          );
        },
      },
    ],
    [t],
  );

  // The action system (R1-11): declared once, placed in the row menu (and its quick icons) and the bulk bar.
  const runner = useActionRunner();
  const actionDefs: ActionDef<Household>[] = [
    {
      id: "open",
      label: t("console.athletes.families.open"),
      icon: <Eye aria-hidden className="size-4" />,
      needs: "one",
      cost: "free",
      spots: ["row"],
      run: ([h]) => void navigate(h!.id),
    },
    {
      id: "message",
      label: t("console.athletes.families.messageHousehold"),
      icon: <Envelope aria-hidden className="size-4" />,
      needs: "one",
      // Reaches a family; the composer is the confirmation.
      cost: "people",
      spots: ["row"],
      collects: true,
      run: ([h]) => setMessaging([h!]),
    },
    {
      id: "message-bulk",
      label: t("console.athletes.families.message"),
      icon: <Envelope aria-hidden className="size-4" />,
      needs: "many",
      cost: "people",
      spots: ["bulk"],
      collects: true,
      run: (rows) => setMessaging(rows),
    },
  ];
  useDeclareActions(t("console.actions.pageHeading"), actionDefs, runner);

  const owing = households.filter((h) => (h.balance?.amountMinor ?? 0) > 0).length;
  const missingConsents = households.filter((h) => h.consents.status !== "complete").length;
  const guardianCount = new Set(households.flatMap((h) => h.guardians.map((g) => g.userId))).size;

  return (
    <div className="space-y-6">
      <ResourcePageHeader
        count={all.data ? households.length : null}
        description={t("console.athletes.families.description")}
        module="M2"
        primary={
          canLink
            ? {
                label: t("console.athletes.families.link"),
                module: "M2",
                onPress: () => void navigate("link"),
              }
            : undefined
        }
        secondary={
          canLink ? (
            <ShortcutButton
              className="max-sm:flex-1"
              icon={<ArrowUpFromLine aria-hidden className="size-4" />}
              label={t("console.guardians.import.action")}
              shortcut="pageImport"
              variant="secondary"
              onPress={() => void navigate("import")}
            />
          ) : undefined
        }
        status="live"
        title={t("console.athletes.families.title")}
      />
      {all.isError ? (
        <ErrorNote error={all.error} onRetry={all.refetch} />
      ) : all.isPending ? (
        <KpiStripSkeleton count={4} label={t("console.athletes.families.figures")} />
      ) : (
        <KpiStrip label={t("console.athletes.families.figures")}>
          <MetricKpi
            label={t("console.athletes.families.households")}
            value={households.length}
            onPress={() => setFilters(NO_FILTERS)}
            isActive={filters.balance === ALL && filters.consents === ALL}
          />
          <MetricKpi label={t("console.athletes.profile.tab.guardians")} value={guardianCount} />
          <MetricKpi
            label={t("console.athletes.families.withBalance")}
            tone={owing ? "warning" : undefined}
            value={owing}
            {...filterToggle(filters.balance, setFilter("balance"))("owing")}
          />
          <MetricKpi
            label={t("console.athletes.families.consentsMissing")}
            tone={missingConsents ? "warning" : undefined}
            value={missingConsents}
            {...filterToggle(filters.consents, setFilter("consents"))("missing")}
          />
        </KpiStrip>
      )}
      <ResourceTable<Household>
        actions={{ defs: actionDefs, runner }}
        ariaLabel={t("console.athletes.families.households")}
        columns={columns}
        csvFilename="households"
        empty={{
          title: t("console.athletes.families.emptyTitle"),
          description: t("console.athletes.families.emptyBody"),
          pictogram: "guardian",
        }}
        filters={[
          {
            id: "balance",
            label: t("console.athletes.profile.billing.balance"),
            allLabel: t("console.athletes.families.anyBalance"),
            options: [
              { id: "owing", label: t("console.athletes.families.owesMoney") },
              { id: "clear", label: t("console.athletes.families.nothingOwed") },
            ],
            // "Owes money" is the server's `owing`; "Nothing owed" narrows here.
            value: filters.balance,
            onChange: setFilter("balance"),
            match: (h, v) => (h.balance?.amountMinor ?? 0) > 0 === (v === "owing"),
          },
          {
            id: "consents",
            label: t("console.athletes.profile.tab.consents"),
            allLabel: t("console.athletes.families.anyConsents"),
            options: [
              { id: "missing", label: t("console.athletes.families.anyMissing") },
              { id: "complete", label: t("console.athletes.families.allGiven") },
              { id: "partial", label: t("console.athletes.families.someMissing") },
              { id: "none", label: t("console.athletes.families.noneGiven") },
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
                  label: t("console.athletes.register.branch"),
                  allLabel: allOf("branch", t("console.athletes.list.allBranches")),
                  options: branches,
                  value: filters.branch,
                  onChange: setFilter("branch"),
                },
              ]
            : []),
        ]}
        getRowId={(h) => h.id}
        resource={resource}
        search={searchText}
        searchPlaceholder={t("console.athletes.families.searchPlaceholder")}
        totals={(rows) => [
          {
            id: "owed",
            label: t("console.list.totalOwed"),
            value: moneyTotals(
              rows.flatMap((h) => (h.balance && h.balance.amountMinor > 0 ? [h.balance] : [])),
            ),
          },
        ]}
        onView={(h) => void navigate(h.id)}
      />
      {runner.host}
      <MessageHouseholds households={messaging} onClose={() => setMessaging(null)} />
    </div>
  );
}

// --- household drawer ---------------------------------------------------------------------------

export function HouseholdRoute() {
  const canLink = useAllowed("guardians", "create");
  const { householdId } = useParams();
  const navigate = useNavigate();
  const api = useApi();
  const households = useAllHouseholds();
  const [messaging, setMessaging] = useState<readonly Household[] | null>(null);
  const h = households.data?.find((x) => x.id === householdId);
  const move = useRouteRecordMove(householdId);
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
  const athletes = details.flatMap((d) => (d.data ? [d.data] : []));
  // `?guardian=<usr_…>` (a GRD-… link): open that guardian's Guardian 360 over the household.
  const [params] = useSearchParams();

  // Guardians in contact order (the primary is always 1), from the M2 guardian links.
  const ordered = (h?.guardians ?? [])
    .map((g) => ({ g, link: links.find((x) => x.userId === g.userId) }))
    .sort((a, b) => (a.link?.order ?? 99) - (b.link?.order ?? 99));

  return (
    <RouteDrawer
      kind="household"
      ariaLabel={h?.name ?? t("console.athletes.families.household")}
      size="lg"
    >
      {households.isError ? (
        <ResourceDrawer hideCancel title={t("console.athletes.families.household")}>
          <ErrorNote error={households.error} onRetry={households.refetch} />
        </ResourceDrawer>
      ) : !h ? (
        <ResourceDrawer
          hideCancel
          title={
            households.isPending
              ? t("console.athletes.families.loading")
              : t("console.athletes.families.notFound")
          }
        >
          {households.isPending ? (
            <RowsSkeleton label={t("console.athletes.families.loadingHousehold")} rows={4} />
          ) : (
            <p className="type-small text-muted">{t("console.athletes.families.outOfScope")}</p>
          )}
        </ResourceDrawer>
      ) : (
        <ResourceDrawer
          cancelLabel={t("console.athletes.common.close")}
          // Previous / next through the households list as filtered and sorted (T18).
          headerActions={
            <RecordPagerControl spec={{ list: "households", id: h.id, onMove: move }} />
          }
          meta={
            <>
              <Chip size="sm" variant="soft">
                <Chip.Label>
                  {t("console.athletes.families.childrenCount", { count: h.children.length })}
                </Chip.Label>
              </Chip>
              <Chip size="sm" variant="soft">
                <Chip.Label>
                  {t("console.athletes.families.guardiansCount", { count: h.guardians.length })}
                </Chip.Label>
              </Chip>
              {h.balance?.amountMinor ? (
                <StatusChip
                  icon={CircleExclamation}
                  label={t("console.athletes.families.owes", { amount: money(h.balance) })}
                  tone="danger"
                />
              ) : null}
            </>
          }
          primary={{
            label: t("console.athletes.families.messageHousehold"),
            onPress: () => setMessaging([h]),
          }}
          secondary={[
            ...(canLink
              ? [
                  {
                    label: t("console.athletes.families.link"),
                    icon: <LinkIcon aria-hidden className="size-4" />,
                    onPress: () => void navigate(`/people/guardians/link?household=${h.id}`),
                  },
                ]
              : []),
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
            <HouseholdGuardians
              athletes={athletes}
              canLink={canLink}
              h={h}
              initialOpen={params.get("guardian")}
              ordered={ordered}
            />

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

            <DrawerSection title={t("console.athletes.families.children")}>
              <ul className="divide-y divide-separator rounded-surface border border-separator">
                {h.children.map((c) => {
                  // ACA-2584: `consents` is the guardian's own yes only; paper is shown apart.
                  const missing = Object.values(c.consents).filter((given) => !given).length;
                  const onPaper = Object.values(c.consentStanding).filter(
                    (s) => s === "paper" || s === "paper_legacy",
                  ).length;
                  // R4: a legacy tick nobody's name was recorded with: shown, never counted.
                  const unconfirmed = Object.values(c.consentStanding).some(
                    (s) => s === "unconfirmed",
                  );
                  return (
                    <li key={c.athleteId} className="flex items-center gap-3 p-3">
                      <span className="min-w-0 flex-1">
                        <Link
                          className="font-semibold text-link"
                          to={`/people/athletes/${c.athleteId}`}
                        >
                          {c.name}
                        </Link>
                        <span className="type-small block text-muted">
                          {c.age} · {c.teams || t("console.athletes.families.noTeam")}
                        </span>
                      </span>
                      <StatusChip
                        icon={missing ? CircleExclamation : CircleCheck}
                        label={
                          missing
                            ? t("console.athletes.families.consentsMissingCount", {
                                count: missing,
                              })
                            : t("console.athletes.families.consentsIn")
                        }
                        tone={missing ? "warning" : "success"}
                      />
                      {onPaper > 0 ? (
                        <span className="type-small text-muted">
                          {t("console.athletes.families.onPaperCount", { count: onPaper })}
                        </span>
                      ) : null}
                      {unconfirmed ? (
                        <StatusChip
                          icon={CircleExclamation}
                          label={t("console.paperForm.unconfirmed")}
                          tone="warning"
                        />
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </DrawerSection>

            <DrawerSection
              action={
                <Link
                  className="type-small font-medium text-link"
                  to={
                    payers(h).length
                      ? `/finance/invoices?payer=${payers(h)
                          .map((p) => encodeURIComponent(p.userId))
                          .join(",")}`
                      : "/finance/invoices"
                  }
                >
                  {t("console.athletes.families.allInvoices")}
                </Link>
              }
              title={t("console.athletes.profile.billing.invoices")}
            >
              <ul className="divide-y divide-separator rounded-surface border border-separator">
                {h.children.map((c) => (
                  <li
                    key={c.athleteId}
                    className="flex items-center justify-between gap-3 p-3 type-small"
                  >
                    <span>{c.firstName}</span>
                    <span
                      className={
                        c.balance?.amountMinor
                          ? "font-semibold text-danger tabular-nums"
                          : "text-muted"
                      }
                    >
                      {c.balance?.amountMinor
                        ? t("console.athletes.families.owed", { amount: money(c.balance) })
                        : t("console.athletes.families.nothingOwed")}
                    </span>
                  </li>
                ))}
                <li className="flex items-center justify-between gap-3 border-t border-separator p-3 type-small font-semibold">
                  <span>
                    {t("console.athletes.families.household")}
                    {payers(h).length ? (
                      <span className="type-small ms-1 font-normal text-muted">
                        ·{" "}
                        {t("console.athletes.families.paidBy", {
                          names: payers(h)
                            .map((p) => p.name)
                            .join(", "),
                        })}
                      </span>
                    ) : null}
                  </span>
                  <span className="tabular-nums">{money(h.balance)}</span>
                </li>
              </ul>
            </DrawerSection>

            <DrawerSection title={t("console.athletes.families.messages")}>
              <p className="type-small text-muted">{t("console.athletes.families.messagesHint")}</p>
              <Link className="type-small font-medium text-link" to="/communication/messages">
                {t("console.athletes.families.openMessages")}
              </Link>
            </DrawerSection>
          </div>
        </ResourceDrawer>
      )}
      <MessageHouseholds households={messaging} onClose={() => setMessaging(null)} />
    </RouteDrawer>
  );
}

type OrderedGuardian = {
  g: Household["guardians"][number];
  link: GuardianView | undefined;
};

/**
 * The household's guardians in contact order. A name opens Guardian 360 (12.28) stacked over
 * the household, read through the link of a child they guard; `?guardian=<usr_…>` (a GRD-…
 * link, ⌘K) opens it once that child's detail has loaded.
 */
function HouseholdGuardians({
  h,
  ordered,
  athletes,
  canLink,
  initialOpen,
}: {
  h: Household;
  ordered: readonly OrderedGuardian[];
  athletes: readonly AdminAthleteDetail[];
  canLink: boolean;
  initialOpen: string | null;
}) {
  const t = useT();
  const { setIsOpen } = useStackedOverlay();
  const coach = useIsTeamScoped();
  // The guardian picked here; until one is, the one the link named.
  const [picked, setPicked] = useState<string | null>(null);
  const openId = picked ?? initialOpen;
  const detailOf = (userId: string) =>
    athletes.find((d) => d.guardians.some((x) => x.userId === userId)) ?? null;
  const canOpen = (userId: string) => detailOf(userId) !== null;
  const open = (userId: string) => {
    setPicked(userId);
    setIsOpen(GUARDIAN_STACK_ID, true);
  };

  // A linked guardian opens once a child's detail naming them has loaded.
  const linkedReady =
    initialOpen !== null && athletes.some((d) => d.guardians.some((x) => x.userId === initialOpen));
  useEffect(() => {
    if (linkedReady) setIsOpen(GUARDIAN_STACK_ID, true);
  }, [linkedReady, setIsOpen]);

  const detail = openId ? detailOf(openId) : null;
  const guardian = detail?.guardians.find((x) => x.userId === openId) ?? null;

  return (
    <>
      <DrawerSection
        action={
          canLink ? (
            <Link
              className="inline-flex items-center gap-1 type-small font-medium text-link"
              to={`/people/guardians/link?household=${h.id}`}
            >
              <LinkIcon aria-hidden className="size-3.5" />
              {t("console.athletes.families.link")}
            </Link>
          ) : undefined
        }
        title={t("console.athletes.families.guardiansOrder")}
      >
        <ol className="divide-y divide-separator rounded-surface border border-separator">
          {ordered.map(({ g, link }) => (
            <li key={g.userId} className="flex items-start gap-3 p-3">
              <PersonAvatar kind="guardian" name={g.name} publicId={g.userId} size="sm" />
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-1.5">
                  {canOpen(g.userId) ? (
                    <button
                      aria-label={t("console.people360.guardian.open", { name: g.name })}
                      className="font-semibold text-link underline-offset-4 hover:underline"
                      type="button"
                      onClick={() => open(g.userId)}
                    >
                      {g.name}
                    </button>
                  ) : (
                    <span className="font-semibold">{g.name}</span>
                  )}
                  {[...new Set(g.relationships.map((r) => r.relationship))].map((r) => {
                    const rel = RELATIONSHIPS.find((x) => x.id === r);
                    return (
                      <Chip key={r} color="accent" size="sm" variant="soft">
                        <Chip.Label>{rel ? t(rel.label) : r}</Chip.Label>
                      </Chip>
                    );
                  })}
                  {g.isPrimary ? (
                    <Chip color="success" size="sm" variant="soft">
                      <Chip.Label>{t("console.athletes.guardian.primaryGuardian")}</Chip.Label>
                    </Chip>
                  ) : null}
                  {g.isPayer ? (
                    <Chip color="accent" size="sm" variant="soft">
                      <Chip.Label>{t("console.athletes.families.payer")}</Chip.Label>
                    </Chip>
                  ) : null}
                </span>
                <span className="type-small block text-muted [overflow-wrap:anywhere]">
                  {[g.email, g.phone].filter(Boolean).join(" · ")}
                </span>
                <span className="type-small block text-muted">
                  {g.relationships
                    .map((r) => {
                      const rel = RELATIONSHIPS.find((x) => x.id === r.relationship);
                      return t("console.athletes.families.relationshipOf", {
                        relationship: rel ? t(rel.label) : r.relationship,
                        child:
                          h.children.find((c) => c.athleteId === r.athleteId)?.firstName ?? "—",
                      });
                    })
                    .join(" · ")}
                  {` · ${t("console.athletes.families.prefers", {
                    channels: (link?.communication ?? g.communication).channels
                      .map((c) => t(CHANNEL_LABEL[c]))
                      .join(", "),
                  })}`}
                  {link && !link.canPickUp
                    ? ` · ${t("console.athletes.families.cantCollect")}`
                    : ""}
                </span>
                {link?.custodyNote ? (
                  <Notice kind="warning" className="mt-1">
                    {link.custodyNote}
                  </Notice>
                ) : null}
              </span>
            </li>
          ))}
        </ol>
      </DrawerSection>
      <StackedDrawer
        ariaLabel={guardian ? guardianName(guardian) : undefined}
        id={GUARDIAN_STACK_ID}
        size="lg"
      >
        {detail && guardian ? (
          <GuardianProfile coach={coach} detail={detail} guardian={guardian} />
        ) : null}
      </StackedDrawer>
    </>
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
  const t = useT();
  return (
    <OverlaySheet
      ariaLabel={t("console.athletes.families.messageHouseholds")}
      isOpen={households !== null}
      size="md"
      onOpenChange={(o) => !o && onClose()}
    >
      {households ? <MessageBody households={households} /> : null}
    </OverlaySheet>
  );
}

function MessageBody({ households }: { households: readonly Household[] }) {
  const t = useT();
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
      notify.success(t("console.athletes.families.sentTo", { count: ok }), {
        description: t("console.athletes.families.oneThreadEach"),
      });
    if (failed.length)
      notify.danger(t("console.athletes.families.notSent", { count: failed.length }), {
        description: failed.join("\n"),
      });
    // All sent: close without the discard prompt.
    if (!failed.length) layer.forceClose();
  };

  return (
    <ResourceDrawer
      primary={
        {
          label: busy
            ? t("console.athletes.families.sending")
            : t("console.athletes.families.sendTo", { count: households.length }),
          onPress: () => void send(),
          isDisabled: busy || !subject.trim() || !body.trim(),
        } as never
      }
      subtitle={t("console.athletes.families.recipients", { count: recipients })}
      title={
        households.length === 1
          ? t("console.athletes.families.messageName", { name: households[0]!.name })
          : t("console.athletes.families.messageHouseholds")
      }
    >
      {/* Sending is the footer button only — Enter in the subject never sends. */}
      <OverlayForm
        className="space-y-4"
        id="families-message"
        isDirty={isDirty}
        onSubmit={() => undefined}
      >
        <TextField isRequired value={subject} onChange={setSubject}>
          <Label>{t("console.athletes.families.subject")}</Label>
          <Input maxLength={120} placeholder={t("console.athletes.families.subjectPlaceholder")} />
        </TextField>
        <TextField isRequired value={body} onChange={setBody}>
          <Label>{t("console.athletes.families.messageLabel")}</Label>
          <TextArea maxLength={2000} rows={6} />
        </TextField>
        <p className="type-small text-muted">{t("console.athletes.families.deliveryNote")}</p>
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

const makeLinkFlow = (t: T) =>
  defineCreateFlow<LinkValues, LinkData>({
    id: "families.guardian.link",
    resource: "athletes",
    tier: "drawer",
    module: "M2",
    title: t("console.athletes.families.link"),
    description: t("console.athletes.families.linkHint"),
    submitLabel: t("console.athletes.guardians.link"),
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
        title: t("console.athletes.guardian.title"),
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
          const who = t("console.athletes.families.section.who");
          const role = t("console.athletes.guardian.section.role");
          return [
            {
              name: "athleteId",
              label: t("console.athletes.families.child"),
              kind: "select",
              required: true,
              wide: true,
              section: who,
              options: children,
            },
            {
              name: "existing",
              label: t("console.athletes.families.hasAccount"),
              kind: "switch",
              wide: true,
              section: who,
              description: t("console.athletes.families.hasAccountHint"),
            },
            {
              name: "guardianUserId",
              label: t("console.athletes.guardian.title"),
              kind: "select",
              required: true,
              wide: true,
              section: who,
              options: guardians,
              hidden: (v) => !v.existing,
            },
            {
              name: "firstName",
              label: t("console.athletes.field.firstName"),
              kind: "text",
              required: true,
              section: who,
              hidden: (v) => Boolean(v.existing),
            },
            {
              name: "lastName",
              label: t("console.athletes.field.lastName"),
              kind: "text",
              required: true,
              section: who,
              hidden: (v) => Boolean(v.existing),
            },
            {
              name: "email",
              label: t("console.athletes.guardian.email"),
              kind: "email",
              required: true,
              section: who,
              hidden: (v) => Boolean(v.existing),
            },
            {
              name: "phone",
              label: t("console.athletes.guardian.phone"),
              kind: "phone",
              section: who,
              hidden: (v) => Boolean(v.existing),
            },
            {
              name: "relationship",
              label: t("console.athletes.guardian.relationship"),
              kind: "select",
              required: true,
              wide: true,
              section: role,
              help: fieldHelp("guardianLink", "relationship"),
              options: RELATIONSHIPS.map((r) => ({ id: r.id, label: t(r.label) })),
            },
            {
              name: "isPrimary",
              label: t("console.athletes.families.isPrimary"),
              kind: "switch",
              section: role,
              help: fieldHelp("guardianLink", "isPrimary"),
            },
            {
              name: "canPickUp",
              label: t("console.athletes.families.canPickUp"),
              kind: "switch",
              section: role,
              help: fieldHelp("guardianLink", "canPickUp"),
            },
          ];
        },
        validate: (v): Record<string, string> => {
          const e: Record<string, string> = {};
          if (!v.athleteId) e.athleteId = t("console.athletes.families.err.child");
          if (!v.relationship) e.relationship = t("console.athletes.families.err.relationship");
          if (v.existing && !v.guardianUserId)
            e.guardianUserId = t("console.athletes.families.err.guardian");
          if (!v.existing) {
            if (!v.firstName.trim()) e.firstName = t("console.athletes.families.err.firstName");
            if (!v.lastName.trim()) e.lastName = t("console.athletes.families.err.lastName");
            if (!/^\S+@\S+\.\S+$/.test(v.email.trim()))
              e.email = t("console.athletes.families.err.email");
          }
          return e;
        },
      },
    ],
  });

export function LinkGuardianRoute() {
  const t = useT();
  const linkFlow = useMemo(() => makeLinkFlow(t), [t]);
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
      // Cancel goes back to the household (guardian) drawer this was opened from.
      prev={householdId ? `/people/guardians/${householdId}` : undefined}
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
        notify.success(t("console.athletes.guardians.linked"), {
          description: `${r.user.firstName} ${r.user.lastName}`,
        });
        return { to: householdId ? `/people/guardians/${householdId}` : "/people/guardians" };
      }}
    />
  );
}
