import {
  isApiError,
  newIdempotencyKey,
  nextStepOf,
  type AccessGrantView,
  type AcademySignIn,
  type StaffInviteView,
} from "@academorix/api";
import {
  useAcademySignIns,
  useAccessGrants,
  useAdminStructure,
  useChangeAccessGrant,
  useCustomRoles,
  useGiveAccessGrant,
  useRevokeAccessGrant,
  useFlag,
  useStaffInvites,
  useStaffPhotoQueue,
} from "@academorix/api/react";
import { avatarRoleForAny, roleAllowedFor, type ScopeNode } from "@academorix/domain";
import {
  ACADEMORIX_CONDITIONS,
  ACADEMORIX_PERMISSIONS,
  ACADEMORIX_ROLES,
  API_KEY_GROUPS,
  academorixIam,
  apiKeyCeiling,
  grantStatus,
  STAFF_ROLE_KEYS,
  type AcademorixCondition,
  type AcademorixGrant,
  type AcademorixPermission,
  type AcademorixRole,
} from "@academorix/iam";
import { useCan, useTenancyContext } from "@academorix/tenancy";
import { CircleCheck, CircleXmark, Clock, Plus } from "@gravity-ui/icons";
import { StatusChip } from "@/components/platform/status";
import { Button, Chip, Tabs } from "@heroui/react";
import { LifecycleChip, ResourceKpis } from "@/components/platform";
import { notify } from "@/components/platform/notify";
import { useMemo, useState } from "react";
import { Outlet, useNavigate, useSearchParams } from "react-router";

import { moduleOn } from "@/functions/config.function";
import { useConsoleSession } from "@/components/console-session/console-session";
import { useI18n, useT } from "@/components/i18n/i18n";
import { useLiveModulesVersion } from "@/functions/remote-config.function";

import { useAllowed } from "../athletes/use-allowed";
import { Bound } from "../commerce/kit";
import {
  type BulkAction,
  type FieldValue,
  type FormField,
  type FormValues,
  type ResourceColumn,
  ResourceTable,
  runBulk,
  useResource,
} from "../crud";
import { OverlayForm, OverlaySheet, ResourceDrawer } from "../drawer";
import { useConsoleList, type StaffRecord } from "../refine";
import { StaffAvatar } from "../staff-avatar";
import { isPlanLimitFailure, UpgradePrompt } from "../plan/upgrade-prompt";
import { ApiKeysPanel } from "./api-keys-card";
import { CustomRolesCard, useRoleLabel } from "./custom-roles-card";
import { grantChangeInput, grantEnd, grantEndDay } from "./grant-change-model";
import { leadDrawerHref } from "../setup/requirements-centre-model";
import { InvitesCard } from "./invites-card";
import { permissionOffered } from "./framework/module-gate";
import { SettingsCard, SettingsPage, SettingsRow, SettingsRows } from "./kit";
import { StaffPhotosPanel, useStaffPhotoFilter } from "./staff-photos-panel";
import { StepUpPanel } from "./step-up-page";

/*
 * Settings → Users & access (row 20.33, Azure/Claude style): three tabs — Members (a table of
 * everyone with access: name, email, role, scope, status; role / status filters; an assignment
 * drawer per person), Roles (the role catalogue with what each role can do per permission
 * group), API keys (the same table + drawer pattern, api-keys-card.tsx) and, for holders of
 * `staff.photos.review`, Photos (the staff official photo queue, staff-photos-panel.tsx; its
 * label carries the number waiting). Deep link a tab with `?tab=roles` / `?tab=api-keys` /
 * `?tab=photos`.
 *
 * Members: everyone with access, with their grants (role @ scope), drawers to
 * give / edit / revoke a grant, and "Explain access" — iam's own explanation of why a person
 * may or may not do something at a scope. Grants are the iam service's (`/iam/grants`);
 * decisions come only from @academorix/iam.
 *
 * Who is listed: everyone holding a grant, plus staff records without one. Names and emails
 * come from the staff list (`GET /tenancy/staff`), then the grant's own subject name; a person
 * in neither shows as "Staff member". Staff invites by email: `InvitesCard` (iam invites),
 * the invite drawer is the child route /settings/users/invite.
 */

interface AccessPerson {
  userId: string;
  name: string;
  email: string | null;
  /** Teams from the staff record (names), when the person has one. */
  teams?: readonly string[];
}

/** A server grant as `@academorix/iam` reads it. */
const toIamGrant = (g: AccessGrantView): AcademorixGrant =>
  ({
    id: g.id,
    subjectId: g.subjectUserId,
    scopePath: g.scopePath,
    conditions: g.conditions as AcademorixCondition[],
    startsAt: g.startsAt,
    expiresAt: g.expiresAt,
    note: g.note,
    ...(g.role ? { role: g.role } : { permission: g.permission }),
  }) as AcademorixGrant;

type Drawer =
  | { kind: "grant"; person: AccessPerson; grant: AcademorixGrant | null }
  | { kind: "explain"; person: AccessPerson }
  | { kind: "member"; person: AccessPerson };

function useScopes() {
  const { model } = useTenancyContext();
  const scopes = model?.scopes ?? [];
  const root = scopes.find((n) => n.parentId === null) ?? null;
  return { scopes, root };
}

function scopeName(scopes: readonly ScopeNode[], path: string) {
  return scopes.find((n) => n.path === path)?.name ?? path;
}

const STATUS_WORD = {
  active: null,
  scheduled: "console.settings.users.status.scheduled",
  expired: "console.settings.users.status.expired",
} as const;

// Tone + icon per grant state (S7): active, not started yet, expired.
const GRANT_ICON = {
  active: CircleCheck,
  scheduled: Clock,
  expired: CircleXmark,
} as const;

function GrantChip({
  grant,
  scopes,
  onPress,
  disabled,
  now,
}: {
  now: Date;
  grant: AcademorixGrant;
  scopes: readonly ScopeNode[];
  onPress: () => void;
  disabled: boolean;
}) {
  const t = useT();
  const roleLabel = useRoleLabel();
  const status = grantStatus(grant, now);
  const what = grant.role
    ? roleLabel(grant.role)
    : ACADEMORIX_PERMISSIONS.info(grant.permission!).label;
  const conds = (grant.conditions ?? []).map((c) => ACADEMORIX_CONDITIONS[c].label).join(", ");
  const text = `${what} @ ${scopeName(scopes, grant.scopePath)}${conds ? ` · ${conds}` : ""}`;
  const wordKey = STATUS_WORD[status];
  const word = wordKey ? t(wordKey) : null;
  return (
    <button
      aria-label={
        word
          ? t("console.settings.users.editGrantStatus", { grant: text, status: word })
          : t("console.settings.users.editGrant", { grant: text })
      }
      className="rounded-full disabled:cursor-default"
      disabled={disabled}
      type="button"
      onClick={onPress}
    >
      <StatusChip
        icon={GRANT_ICON[status]}
        label={`${text}${word ? ` — ${word}` : ""}${
          grant.expiresAt && status === "active"
            ? t("console.settings.users.until", { date: grant.expiresAt.slice(0, 10) })
            : ""
        }`}
        tone={status === "active" ? "success" : "warning"}
      />
    </button>
  );
}

type AccessTab = "members" | "roles" | "api-keys" | "photos" | "step-up";
const TABS: readonly AccessTab[] = ["members", "roles", "api-keys", "step-up", "photos"];

interface MemberRow {
  person: AccessPerson;
  grants: AcademorixGrant[];
  /** Active if any grant is active; otherwise the first grant's status; none without grants. */
  status: "active" | "scheduled" | "expired" | "none";
}

/** A person's overall status from their grants (the table's Status column and filter). */
export function memberStatus(
  grants: readonly Pick<AcademorixGrant, "startsAt" | "expiresAt">[],
  now: Date,
): MemberRow["status"] {
  if (grants.length === 0) return "none";
  const all = grants.map((g) => grantStatus(g, now));
  if (all.includes("active")) return "active";
  return all.includes("scheduled") ? "scheduled" : "expired";
}

const MEMBER_STATUS = {
  active: { lifecycle: "active", key: "console.settings.users.memberStatus.active" },
  scheduled: { lifecycle: "pending", key: "console.settings.users.memberStatus.scheduled" },
  expired: { lifecycle: "archived", key: "console.settings.users.memberStatus.expired" },
  none: { lifecycle: "inactive", key: "console.settings.users.memberStatus.none" },
} as const;

export function UsersAccessContent() {
  const t = useT();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  // Photos only for reviewers (hides the tab; the queue endpoint re-checks the permission).
  const canReviewPhotos = useCan("staff.photos.review", null);
  // ACA-3565: "Confirm it's you" (board SettingsStepUp) while the platform policy flag is on.
  const stepUpOn = useFlag("security.stepUpPolicy") === true;
  const tabs = TABS.filter(
    (x) => (x !== "photos" || canReviewPhotos) && (x !== "step-up" || stepUpOn),
  );
  const tab: AccessTab = tabs.find((x) => x === params.get("tab")) ?? "members";
  const invites = useStaffInvites();
  // The same read as the Photos panel (same filter, same key), so the count costs nothing extra.
  const [photoFilter] = useStaffPhotoFilter();
  const photoQueue = useStaffPhotoQueue(photoFilter, canReviewPhotos);
  const waiting = photoQueue.data?.counts.pending ?? 0;
  const tabLabel = (x: AccessTab) =>
    x === "photos"
      ? waiting
        ? t("console.staffPhoto.queue.tabCount", { count: waiting })
        : t("console.staffPhoto.queue.tab")
      : x === "step-up"
        ? t("console.settings.stepUp.title")
        : t(`console.settings.users.tab.${x}`);

  return (
    <SettingsPage
      actions={
        tab === "members" && invites.data?.canInvite ? (
          <Button size="sm" onPress={() => void navigate("invite")}>
            <Plus aria-hidden className="size-4" />
            {t("console.users.invite.action")}
          </Button>
        ) : null
      }
      description={t("console.settings.users.description")}
      title={t("console.settings.users.title")}
    >
      <Tabs
        selectedKey={tab}
        onSelectionChange={(k) =>
          setParams(
            (p) => {
              const next = new URLSearchParams(p);
              if (k === "members") next.delete("tab");
              else next.set("tab", String(k));
              return next;
            },
            { replace: true },
          )
        }
      >
        <Tabs.ListContainer>
          <Tabs.List aria-label={t("console.settings.users.title")}>
            {tabs.map((x) => (
              <Tabs.Tab key={x} id={x}>
                {tabLabel(x)}
                <Tabs.Indicator />
              </Tabs.Tab>
            ))}
          </Tabs.List>
        </Tabs.ListContainer>
        <Tabs.Panel className="space-y-6 pt-4" id="members">
          <MembersPanel />
          <InvitesCard />
        </Tabs.Panel>
        <Tabs.Panel className="pt-4" id="roles">
          <RolesPanel />
        </Tabs.Panel>
        <Tabs.Panel className="pt-4" id="api-keys">
          <ApiKeysPanel />
        </Tabs.Panel>
        {stepUpOn ? (
          <Tabs.Panel className="pt-4" id="step-up">
            <StepUpPanel />
          </Tabs.Panel>
        ) : null}
        {canReviewPhotos ? (
          <Tabs.Panel className="pt-4" id="photos">
            <StaffPhotosPanel />
          </Tabs.Panel>
        ) : null}
      </Tabs>
      <Outlet />
    </SettingsPage>
  );
}

/** Members: everyone with access, as a table (name, email, roles, scopes, status), filters, drawers. */
function MembersPanel() {
  const t = useT();
  const roleLabel = useRoleLabel();
  const me = useConsoleSession().me;
  const staff = useConsoleList<StaffRecord>("staff");
  const { scopes, root } = useScopes();
  const list = useAccessGrants();
  const grants = useMemo(() => (list.data ?? []).map(toIamGrant), [list.data]);
  const [now] = useState(() => new Date());
  const people = useMemo<AccessPerson[]>(() => {
    const known = new Map<string, AccessPerson>();
    for (const s of staff.data ?? [])
      known.set(s.staff.userId as string, {
        userId: s.staff.userId as string,
        name: s.staff.displayName,
        email: s.email,
        teams: s.teams.map((x) => x.name),
      });
    if (me)
      known.set(me.user.id as string, {
        ...known.get(me.user.id as string),
        userId: me.user.id as string,
        name: `${me.user.firstName} ${me.user.lastName}`.trim(),
        email: me.user.email,
      });
    const out = new Map(known);
    for (const g of list.data ?? [])
      if (!out.has(g.subjectUserId))
        out.set(g.subjectUserId, {
          userId: g.subjectUserId,
          name: g.subjectName || t("console.users.unknownPerson"),
          email: g.subjectEmail ?? null,
        });
    // Everyone with a grant, plus staff without one; named people first.
    const withGrant = new Set((list.data ?? []).map((g) => g.subjectUserId));
    return [...out.values()]
      .filter(
        (p) => withGrant.has(p.userId) || staff.data?.some((s) => s.staff.userId === p.userId),
      )
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [staff.data, list.data, me, t]);
  const rows = useMemo<MemberRow[]>(
    () =>
      people.map((person) => {
        const mine = grants.filter((g) => g.subjectId === person.userId);
        return { person, grants: mine, status: memberStatus(mine, now) };
      }),
    [people, grants, now],
  );
  const canManage = useAllowed("users-access", "create");
  const [drawer, setDrawer] = useState<Drawer | null>(null);
  // The member drawer's extras come from hooks this page already uses: the invites list, and
  // (for people who may read the audit log) the academy's recent sign-ins.
  const invitesQ = useStaffInvites();
  const canAudit = useCan("audit.view", null);
  const signIns = useAcademySignIns({}, canAudit);
  // Bulk "remove access": revoke every grant the selected members hold. Your own row is skipped
  // so you can't lock yourself out here; iam re-checks each revoke (and refuses the last owner).
  const revoke = useRevokeAccessGrant();
  const removable = (r: MemberRow) =>
    r.grants.length > 0 && r.person.userId !== (me?.user.id as string | undefined);
  const bulkActions: readonly BulkAction<MemberRow>[] = canManage
    ? [
        {
          id: "revoke",
          label: t("console.settings.users.bulkRevoke"),
          tone: "danger",
          confirm: (picked) => ({
            title: t("console.settings.users.bulkRevokeTitle", {
              count: picked.filter(removable).length,
            }),
            body: t("console.settings.users.bulkRevokeBody"),
            confirmLabel: t("console.settings.users.bulkRevoke"),
            tone: "danger",
          }),
          onAction: (picked) =>
            runBulk(
              t,
              picked,
              async (r) => {
                for (const g of r.grants) await revoke.mutateAsync(g.id);
              },
              {
                applies: removable,
                done: (count) => t("console.settings.users.bulkRevoked", { count }),
              },
            ),
        },
      ]
    : [];

  const resource = useResource<MemberRow>({
    noun: t("console.settings.users.member"),
    plural: t("console.settings.users.members"),
    list: {
      data: list.data ? rows : undefined,
      isPending: list.isPending,
      isError: list.isError,
      error: list.error,
      refetch: () => list.refetch(),
    },
  });

  const roleNames = (r: MemberRow) =>
    [...new Set(r.grants.map((g) => (g.role ? roleLabel(g.role) : null)).filter(Boolean))].join(
      ", ",
    );
  const scopeNames = (r: MemberRow) =>
    [...new Set(r.grants.map((g) => scopeName(scopes, g.scopePath)))].join(", ");

  const columns: readonly ResourceColumn<MemberRow>[] = [
    {
      id: "name",
      header: t("console.settings.users.column.name"),
      isPrimary: true,
      value: (r) => r.person.name,
      cell: (r) => (
        <span className="flex items-center gap-3">
          <StaffAvatar
            name={r.person.name}
            role={avatarRoleForAny(r.grants.map((g) => g.role))}
            seed={r.person.userId}
            userId={r.person.userId}
          />
          <span className="flex min-w-0 flex-col">
            <span className="truncate font-medium">{r.person.name}</span>
            {r.person.email ? (
              <span className="type-small truncate text-muted" dir="ltr">
                {r.person.email}
              </span>
            ) : null}
          </span>
        </span>
      ),
      minWidth: 220,
    },
    {
      id: "role",
      header: t("console.settings.users.column.role"),
      value: roleNames,
      card: "subtitle",
    },
    {
      id: "scope",
      header: t("console.settings.users.column.scope"),
      value: scopeNames,
      card: "field",
    },
    {
      id: "access",
      header: t("console.settings.users.column.access"),
      sortable: false,
      csv: false,
      minWidth: 260,
      cell: (r) =>
        r.grants.length === 0 ? (
          <span className="text-muted">{t("console.settings.users.noAccess")}</span>
        ) : (
          <span className="flex flex-wrap gap-1.5">
            {r.grants.map((g) => (
              <GrantChip
                key={g.id}
                disabled={!canManage}
                grant={g}
                now={now}
                scopes={scopes}
                onPress={() => setDrawer({ kind: "grant", person: r.person, grant: g })}
              />
            ))}
          </span>
        ),
      defaultHidden: true,
    },
    {
      id: "status",
      header: t("console.settings.users.column.status"),
      value: (r) => t(MEMBER_STATUS[r.status].key),
      card: "status",
      cell: (r) => (
        <LifecycleChip
          label={t(MEMBER_STATUS[r.status].key)}
          status={MEMBER_STATUS[r.status].lifecycle}
        />
      ),
    },
  ];

  const roleOptions = STAFF_ROLE_KEYS.map((r) => ({ id: r, label: ACADEMORIX_ROLES[r].label }));
  const statusOptions = (Object.keys(MEMBER_STATUS) as MemberRow["status"][]).map((s) => ({
    id: s,
    label: t(MEMBER_STATUS[s].key),
  }));

  const byStatus = (s: MemberRow["status"]) => (r: readonly MemberRow[]) =>
    r.filter((x) => x.status === s).length;

  return (
    <>
      {/* HeroUI Pro KPI group over the same rows the table shows (backlog E23). */}
      <ResourceKpis
        items={[
          { id: "total", label: t("console.settings.users.members"), value: (r) => r.length },
          {
            id: "active",
            label: t(MEMBER_STATUS.active.key),
            value: byStatus("active"),
          },
          {
            id: "scheduled",
            label: t(MEMBER_STATUS.scheduled.key),
            value: byStatus("scheduled"),
          },
          {
            id: "expired",
            label: t(MEMBER_STATUS.expired.key),
            value: byStatus("expired"),
            warn: "warning",
          },
          { id: "none", label: t(MEMBER_STATUS.none.key), value: byStatus("none") },
        ]}
        label={t("console.settings.users.kpi.label")}
        rows={list.data ? rows : null}
      />
      <ResourceTable
        ariaLabel={t("console.settings.users.members")}
        columns={columns}
        csvFilename="members"
        empty={{
          title: t("console.users.noPeople"),
          description: t("console.users.noPeopleWhy"),
        }}
        filters={[
          {
            id: "role",
            label: t("console.settings.users.column.role"),
            allLabel: t("console.settings.users.filter.allRoles"),
            options: roleOptions,
            match: (r, v) => r.grants.some((g) => g.role === v),
          },
          {
            id: "status",
            label: t("console.settings.users.column.status"),
            allLabel: t("console.settings.users.filter.allStatuses"),
            options: statusOptions,
            match: (r, v) => r.status === v,
          },
        ]}
        getRowId={(r) => r.person.userId}
        resource={resource}
        rowActions={[
          ...(canManage
            ? [
                {
                  id: "assign",
                  label: t("console.settings.users.addGrant"),
                  onAction: (r: MemberRow) =>
                    setDrawer({ kind: "grant", person: r.person, grant: null }),
                },
              ]
            : []),
          {
            id: "explain",
            label: t("console.settings.users.explain"),
            onAction: (r: MemberRow) => setDrawer({ kind: "explain", person: r.person }),
          },
        ]}
        search={(r) => `${r.person.name} ${r.person.email ?? ""} ${roleNames(r)} ${scopeNames(r)}`}
        bulkActions={bulkActions}
        onView={(r) => setDrawer({ kind: "member", person: r.person })}
      />

      <OverlaySheet
        ariaLabel={
          drawer?.kind === "explain"
            ? t("console.settings.users.explain")
            : t("console.settings.users.grantAccess")
        }
        isOpen={drawer !== null}
        size="md"
        onOpenChange={(open) => !open && setDrawer(null)}
      >
        {drawer?.kind === "grant" ? (
          <GrantDrawer
            grant={drawer.grant}
            person={drawer.person}
            root={root?.path ?? ""}
            scopes={scopes}
            onDone={() => setDrawer(null)}
          />
        ) : drawer?.kind === "explain" ? (
          <ExplainDrawer grants={grants} person={drawer.person} root={root} scopes={scopes} />
        ) : drawer?.kind === "member" ? (
          <MemberDrawer
            canManage={canManage}
            grants={grants.filter((g) => g.subjectId === drawer.person.userId)}
            invites={(invitesQ.data?.invites ?? []).filter(
              (i) =>
                !!drawer.person.email &&
                i.email.toLowerCase() === drawer.person.email.toLowerCase(),
            )}
            lastSignIn={
              !canAudit
                ? "hidden"
                : (signIns.data?.pages
                    .flatMap((pg) => pg.items)
                    .find((i) => i.userId === drawer.person.userId) ?? null)
            }
            now={now}
            person={drawer.person}
            scopes={scopes}
            onAdd={() => setDrawer({ kind: "grant", person: drawer.person, grant: null })}
            onEdit={(g) => setDrawer({ kind: "grant", person: drawer.person, grant: g })}
            onExplain={() => setDrawer({ kind: "explain", person: drawer.person })}
          />
        ) : null}
      </OverlaySheet>
    </>
  );
}

/** What a person can do, from their current roles: the highest level per permission group. */
export function permissionSummary(grants: readonly AcademorixGrant[], now: Date) {
  const best = new Map<string, { group: (typeof API_KEY_GROUPS)[number]; level: string }>();
  for (const g of grants) {
    if (!g.role || grantStatus(g, now) !== "active") continue;
    for (const [group, level] of roleGroups(g.role)) {
      const cur = best.get(group.id);
      if (!cur || level === "full") best.set(group.id, { group, level });
    }
  }
  return [...best.values()];
}

/**
 * The member drawer (backlog E17): who they are, their roles and where each applies, what those
 * roles let them do, the teams they belong to, their last sign-in and the invites sent to their
 * address; add / edit a grant and "Explain access" stay one press away. Everything comes from
 * hooks the page already holds (grants, staff list, invites, the academy's sign-ins).
 */
function MemberDrawer({
  person,
  grants,
  invites,
  lastSignIn,
  scopes,
  now,
  canManage,
  onAdd,
  onEdit,
  onExplain,
}: {
  person: AccessPerson;
  grants: readonly AcademorixGrant[];
  invites: readonly StaffInviteView[];
  /** `hidden`: the caller may not read sign-ins; `null`: none in the recent list. */
  lastSignIn: AcademySignIn | "hidden" | null;
  scopes: readonly ScopeNode[];
  now: Date;
  canManage: boolean;
  onAdd: () => void;
  onEdit: (g: AcademorixGrant) => void;
  onExplain: () => void;
}) {
  const { t, formatLocale } = useI18n();
  const when = new Intl.DateTimeFormat(formatLocale, { dateStyle: "medium", timeStyle: "short" });
  const day = new Intl.DateTimeFormat(formatLocale, { dateStyle: "medium" });
  const permissions = permissionSummary(grants, now);
  const section = "space-y-2";
  const heading = "type-label text-muted";
  return (
    <ResourceDrawer
      primary={
        canManage ? { label: t("console.settings.users.addGrant"), onPress: onAdd } : undefined
      }
      secondary={[{ label: t("console.settings.users.explain"), onPress: onExplain }]}
      subtitle={person.email ?? undefined}
      title={person.name}
    >
      <div className="space-y-6">
        <section aria-label={t("console.settings.users.assignments")} className={section}>
          <h3 className={heading}>{t("console.settings.users.assignments")}</h3>
          {grants.length === 0 ? (
            <p className="type-small text-muted">{t("console.settings.users.noAccess")}</p>
          ) : (
            <span className="flex flex-wrap gap-1.5">
              {grants.map((g) => (
                <GrantChip
                  key={g.id}
                  disabled={!canManage}
                  grant={g}
                  now={now}
                  scopes={scopes}
                  onPress={() => onEdit(g)}
                />
              ))}
            </span>
          )}
        </section>

        <section aria-label={t("console.settings.users.drawer.permissions")} className={section}>
          <h3 className={heading}>{t("console.settings.users.drawer.permissions")}</h3>
          {permissions.length === 0 ? (
            <p className="type-small text-muted">
              {t("console.settings.users.drawer.permissionsNone")}
            </p>
          ) : (
            <>
              <span className="flex flex-wrap gap-1.5">
                {permissions.map(({ group, level }) => (
                  <Chip key={group.id} size="sm" variant="soft">
                    <Chip.Label>
                      {t("console.settings.users.roleCan", {
                        group: t.dynamic(`console.settings.apiKeys.group.${group.id}`, group.label),
                        level: t(
                          level === "full"
                            ? "console.settings.users.roleLevel.manage"
                            : "console.settings.users.roleLevel.view",
                        ),
                      })}
                    </Chip.Label>
                  </Chip>
                ))}
              </span>
              <p className="type-small text-muted">
                {t("console.settings.users.drawer.permissionsHelp")}
              </p>
            </>
          )}
        </section>

        {person.teams && person.teams.length > 0 ? (
          <section aria-label={t("console.settings.users.drawer.teams")} className={section}>
            <h3 className={heading}>{t("console.settings.users.drawer.teams")}</h3>
            <span className="flex flex-wrap gap-1.5">
              {person.teams.map((name) => (
                <Chip key={name} size="sm" variant="soft">
                  <Chip.Label>{name}</Chip.Label>
                </Chip>
              ))}
            </span>
          </section>
        ) : null}

        <section aria-label={t("console.settings.users.drawer.signIn")} className={section}>
          <h3 className={heading}>{t("console.settings.users.drawer.signIn")}</h3>
          <p className="type-small">
            {lastSignIn === "hidden" ? (
              <span className="text-muted">{t("console.settings.users.drawer.signInHidden")}</span>
            ) : lastSignIn === null ? (
              <span className="text-muted">{t("console.settings.users.drawer.signInNone")}</span>
            ) : (
              <>
                {when.format(new Date(lastSignIn.at))}
                {[lastSignIn.browser, lastSignIn.os].filter(Boolean).length > 0 ? (
                  <span className="text-muted">
                    {" · "}
                    {[lastSignIn.browser, lastSignIn.os].filter(Boolean).join(" · ")}
                  </span>
                ) : null}
              </>
            )}
          </p>
        </section>

        <section aria-label={t("console.settings.users.drawer.invites")} className={section}>
          <h3 className={heading}>{t("console.settings.users.drawer.invites")}</h3>
          {invites.length === 0 ? (
            <p className="type-small text-muted">
              {t("console.settings.users.drawer.invitesNone")}
            </p>
          ) : (
            <ul className="space-y-1">
              {invites.map((i) => (
                <li key={i.id} className="type-small">
                  <span className="font-medium">
                    {t.dynamic(`console.settings.users.drawer.inviteStatus.${i.status}`, i.status)}
                  </span>
                  <span className="text-muted">
                    {" · "}
                    {t("console.settings.users.drawer.inviteRow", {
                      role: t.dynamic(`console.onb.staff.role.${i.role}`, i.role),
                      by: i.invitedByName,
                      date: day.format(new Date(i.createdAt)),
                    })}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </ResourceDrawer>
  );
}

/** Roles: the role catalogue, each with what it can do per permission group (Manage / View). */
function RolesPanel() {
  return (
    <div className="space-y-6">
      <CustomRolesCard />
      <BuiltInRoles />
    </div>
  );
}

function BuiltInRoles() {
  const t = useT();
  return (
    <SettingsCard
      flush
      helper={t("console.settings.users.rolesHelper")}
      title={t("console.settings.users.rolesTitle")}
    >
      <SettingsRows>
        {STAFF_ROLE_KEYS.map((r) => {
          const can = roleGroups(r);
          return (
            <SettingsRow
              key={r}
              description={
                <span className="mt-1 flex flex-col gap-2">
                  <span>{ACADEMORIX_ROLES[r].description}</span>
                  <span className="flex flex-wrap gap-1.5">
                    {can.map(([group, level]) => (
                      <Chip key={group.id} size="sm" variant="soft">
                        <Chip.Label>
                          {t("console.settings.users.roleCan", {
                            group: t.dynamic(
                              `console.settings.apiKeys.group.${group.id}`,
                              group.label,
                            ),
                            level: t(
                              level === "full"
                                ? "console.settings.users.roleLevel.manage"
                                : "console.settings.users.roleLevel.view",
                            ),
                          })}
                        </Chip.Label>
                      </Chip>
                    ))}
                  </span>
                </span>
              }
              label={ACADEMORIX_ROLES[r].label}
            />
          );
        })}
      </SettingsRows>
    </SettingsCard>
  );
}

/** What a role can do per permission group, from the catalog (the same cap a key uses). */
export function roleGroups(role: AcademorixRole) {
  const ceiling = apiKeyCeiling([{ id: "r", subjectId: "r", role, scopePath: "root" }], "root");
  return API_KEY_GROUPS.flatMap((g) => (ceiling[g.id] ? [[g, ceiling[g.id]!] as const] : []));
}

// --- add / edit / revoke ------------------------------------------------------------------------

/** A condition key the catalogue knows (the form's multiselect holds plain text). */
const isCondition = (c: string): c is AcademorixCondition =>
  Object.hasOwn(ACADEMORIX_CONDITIONS, c);

/** The catalogue conditions among a form field's value; anything else is dropped. */
const conditionsOf = (v: FieldValue): AcademorixCondition[] =>
  typeof v === "object" && v !== null ? v.filter(isCondition) : [];

/** What the grant drawer's form holds, before the role is known to be a catalogue role. */
interface GrantDraft {
  subjectId: string;
  /** A catalogue role key or `custom:<id>`; empty when the field holds nothing. */
  role: string;
  scopePath: string;
  conditions: AcademorixCondition[];
  expiresAt: string | null;
  note: string | null;
}

const CONDITION_OPTIONS = (Object.keys(ACADEMORIX_CONDITIONS) as AcademorixCondition[]).map(
  (c) => ({
    id: c,
    label: ACADEMORIX_CONDITIONS[c].label,
  }),
);

function GrantDrawer({
  person,
  grant,
  scopes,
  root,
  onDone,
}: {
  person: AccessPerson;
  grant: AcademorixGrant | null;
  scopes: readonly ScopeNode[];
  root: string;
  onDone: () => void;
}) {
  const initial: FormValues = {
    role: grant?.role ?? "coach",
    scope: scopes.find((n) => n.path === (grant?.scopePath ?? root))?.id ?? null,
    conditions: grant?.conditions ?? [],
    expiresAt: grantEndDay(grant?.expiresAt),
    note: grant?.note ?? "",
  };
  const t = useT();
  const roleLabel = useRoleLabel();
  const customRoles = useCustomRoles().data ?? [];
  const [values, setValues] = useState<FormValues>(initial);
  const [errors, setErrors] = useState<string[]>([]);
  const [refused, setRefused] = useState<string | null>(null);
  const [planLimited, setPlanLimited] = useState(false);
  // ACA-2926: the server says the refusal is one only the safeguarding lead role confers.
  const [namesLead, setNamesLead] = useState(false);
  const navigate = useNavigate();
  const give = useGiveAccessGrant();
  const change = useChangeAccessGrant();
  const revoke = useRevokeAccessGrant();
  const [idem] = useState(newIdempotencyKey);
  const dirty = JSON.stringify(values) !== JSON.stringify(initial);
  const id = "iam-grant-form";
  // The business type's roles only (row 2.49: a gym has no head coach); the server enforces it.
  const businessType = useAdminStructure().data?.tenant.businessType ?? "academy";
  // ACA-2774: only an owner gives the owner role (a co-owner); iam refuses anyone else. Hidden from
  // an admin, who would only be refused; an owner grant being edited keeps its role listed.
  const canGiveOwner = useCan("settings.ownership.transfer", null);
  const offerRole = (r: string) => r !== "owner" || canGiveOwner || grant?.role === "owner";
  const roleKeys = STAFF_ROLE_KEYS.filter((r) => offerRole(r) && roleAllowedFor(businessType, r));

  const fields: FormField<FormValues>[] = [
    {
      name: "role",
      label: t("console.settings.users.role"),
      kind: "select",
      required: true,
      options: [
        ...roleKeys.map((r) => ({
          id: r as string,
          label: ACADEMORIX_ROLES[r].label,
        })),
        ...customRoles.map((r) => ({ id: `custom:${r.id}`, label: r.name })),
      ],
    },
    { name: "scope", label: t("console.settings.users.where"), kind: "scope", required: true },
    {
      name: "conditions",
      label: t("console.settings.users.onlyFor"),
      kind: "multiselect",
      options: CONDITION_OPTIONS,
    },
    { name: "expiresAt", label: t("console.settings.users.endsOn"), kind: "date" },
    { name: "note", label: t("console.settings.users.note"), kind: "textarea" },
  ];
  // A grant's role and place are fixed once given (the server edits only the end date, note
  // and conditions): to change either, revoke it and give a new one.
  const isCustom = String(grant?.role ?? values.role ?? "").startsWith("custom:");
  const shown = (
    grant ? fields.filter((f) => f.name !== "role" && f.name !== "scope") : fields
  ).filter((f) => !(isCustom && f.name === "conditions")); // a custom role has no conditions (ADR 0032)

  const toGrant = (): GrantDraft => {
    const path = scopes.find((n) => n.id === values.scope)?.path ?? "";
    // An unchanged day keeps the stored end exactly (it may not be 23:59:59Z): see grant-change-model.
    const exp = grantEnd(grant?.expiresAt, values.expiresAt).expiresAt;
    return {
      subjectId: person.userId,
      // The form's select holds a catalogue role or `custom:<id>`: kept as text, checked below.
      role: typeof values.role === "string" ? values.role : "",
      scopePath: path,
      conditions: isCustom ? [] : conditionsOf(values.conditions),
      expiresAt: exp,
      note: typeof values.note === "string" && values.note.trim() ? values.note.trim() : null,
    };
  };

  return (
    <ResourceDrawer
      primary={{
        label: grant ? t("console.settings.users.saveGrant") : t("console.settings.users.addGrant"),
        form: id,
      }}
      secondary={
        grant
          ? [
              {
                label: t("console.settings.users.revoke"),
                variant: "danger-soft",
                onPress: () => {
                  revoke.mutate(grant.id, {
                    onSuccess: () => {
                      notify.success(
                        t("console.settings.users.revoked", {
                          role: roleLabel(grant.role ?? ""),
                          name: person.name,
                        }),
                      );
                      onDone();
                    },
                    onError: (e) =>
                      setRefused(
                        isApiError(e) ? e.message : t("console.settings.users.revokeFailed"),
                      ),
                  });
                },
              },
            ]
          : undefined
      }
      subtitle={t("console.settings.users.grantSubtitle")}
      title={
        grant
          ? t("console.settings.users.editGrantTitle", { name: person.name })
          : t("console.settings.users.giveAccessTitle", { name: person.name })
      }
    >
      <OverlayForm
        id={id}
        isDirty={dirty}
        onSubmit={async () => {
          const g = toGrant();
          // A custom role isn't in the catalog: the server checks it exists and that you hold it.
          const role = g.role;
          let problems: string[];
          if (role.startsWith("custom:")) problems = [];
          else if (!academorixIam.isRole(role)) problems = [`Unknown role "${role}".`];
          else problems = academorixIam.validateGrant({ ...g, id: grant?.id ?? "new", role });
          setErrors(problems);
          setRefused(null);
          if (problems.length) return;
          try {
            // The end goes only when the day changed (the server keeps it otherwise), so a
            // restricted grant ending at another time of day can still have its note changed.
            if (grant)
              await change.mutateAsync(
                grantChangeInput({
                  idempotencyKey: idem,
                  id: grant.id,
                  current: grant.expiresAt,
                  day: values.expiresAt,
                  note: g.note ?? null,
                  conditions: g.conditions ?? [],
                }),
              );
            else
              await give.mutateAsync({
                idempotencyKey: idem,
                subjectUserId: person.userId,
                role: g.role,
                scopeId: String(values.scope ?? ""),
                conditions: [...(g.conditions ?? [])],
                expiresAt: g.expiresAt ?? null,
                note: g.note ?? null,
              });
          } catch (e) {
            // The server's answer (no permission there, the plan's staff-login cap, …) — kept
            // in the drawer so the form isn't lost. A plan cap gets the upgrade prompt.
            setRefused(isApiError(e) ? e.message : t("console.settings.users.saveFailed"));
            if (isPlanLimitFailure(e)) setPlanLimited(true);
            setNamesLead(nextStepOf(e) === "name_safeguarding_lead");
            return;
          }
          notify.success(
            grant
              ? t("console.settings.users.grantSaved")
              : t("console.settings.users.accessGiven", { name: person.name }),
          );
          onDone();
        }}
      >
        <div className="grid gap-4">
          {grant ? (
            <p className="type-small text-muted">
              {t("console.settings.users.fixedNote", {
                role: roleLabel(grant.role ?? ""),
                scope: scopeName(scopes, grant.scopePath),
              })}
            </p>
          ) : null}
          {shown.map((f) => (
            <Bound
              key={f.name}
              field={f}
              value={values[f.name] ?? null}
              onChange={(v: FieldValue) => setValues((s) => ({ ...s, [f.name]: v }))}
            />
          ))}
          {errors.length ? (
            <ul className="type-small text-danger" role="alert">
              {errors.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          ) : null}
          {refused ? (
            namesLead ? (
              <div className="grid gap-2" role="alert">
                <p className="type-small text-danger">
                  {t("console.settings.users.nameLead.refused")}
                </p>
                <Button
                  className="justify-self-start"
                  size="sm"
                  variant="secondary"
                  onPress={() => void navigate(leadDrawerHref())}
                >
                  {t("console.settings.users.nameLead.action")}
                </Button>
              </div>
            ) : planLimited ? (
              <UpgradePrompt message={refused} />
            ) : (
              <p className="type-small text-danger" role="alert">
                {refused}
              </p>
            )
          ) : null}
        </div>
      </OverlayForm>
    </ResourceDrawer>
  );
}

// --- explain --------------------------------------------------------------------------------------

const PERMISSION_OPTIONS = ACADEMORIX_PERMISSIONS.groups().flatMap((g) =>
  g.permissions.map((p) => ({ id: p.key, label: `${g.group} — ${p.label}` })),
);

const OUTCOME_KEY = {
  allowed: "console.settings.users.outcome.allowed",
  expired: "console.settings.users.outcome.expired",
  scheduled: "console.settings.users.outcome.scheduled",
  "out-of-scope": "console.settings.users.outcome.outOfScope",
  "no-permission": "console.settings.users.outcome.noPermission",
  "condition-failed": "console.settings.users.outcome.conditionFailed",
  "unknown-role": "console.settings.users.outcome.unknownRole",
  "other-subject": "console.settings.users.outcome.otherSubject",
} as const;
const outcomeKey = (o: string) =>
  o in OUTCOME_KEY ? OUTCOME_KEY[o as keyof typeof OUTCOME_KEY] : null;

function ExplainDrawer({
  person,
  grants,
  scopes,
  root,
}: {
  person: AccessPerson;
  grants: readonly AcademorixGrant[];
  scopes: readonly ScopeNode[];
  root: ScopeNode | null;
}) {
  const t = useT();
  const [permission, setPermission] = useState<AcademorixPermission>("athletes.edit");
  const [scopeId, setScopeId] = useState<string | null>(root?.id ?? null);
  const node = scopes.find((n) => n.id === scopeId) ?? root;
  const subject = { id: person.userId };
  const object = node ? { type: "scope", id: node.id, scopePath: node.path } : null;
  const why = academorixIam.explain(grants, subject, permission, object);
  // A module that is off lists none of its permissions (review F10); the live module set
  // re-renders this when the Member Config changes.
  useLiveModulesVersion();
  const offered = (key: string) => permissionOffered(key, moduleOn);
  const options = PERMISSION_OPTIONS.filter((o) => offered(o.id));
  // iam explains in scope paths; show the tenant's names instead.
  const byLength = [...scopes].sort((a, b) => b.path.length - a.path.length);
  const named = (text: string) => byLength.reduce((acc, n) => acc.split(n.path).join(n.name), text);
  const outcome = (o: string) => {
    const key = outcomeKey(o);
    return key ? t(key) : o;
  };
  const effective = node
    ? academorixIam.resolvePermissions(grants, node.path, { subjectId: person.userId })
    : null;

  return (
    <ResourceDrawer
      hideCancel
      subtitle={t("console.settings.users.explainSubtitle")}
      title={t("console.settings.users.explainTitle", { name: person.name })}
    >
      <div className="grid gap-4">
        <Bound
          field={{
            name: "permission",
            label: t("console.settings.users.canThey"),
            kind: "select",
            options,
          }}
          value={permission}
          onChange={(v) =>
            typeof v === "string" && ACADEMORIX_PERMISSIONS.has(v) && setPermission(v)
          }
        />
        <Bound
          field={{ name: "scope", label: t("console.settings.users.at"), kind: "scope" }}
          value={scopeId}
          onChange={(v) => setScopeId(typeof v === "string" ? v : null)}
        />
        <div aria-live="polite" className="rounded-surface border border-separator bg-surface p-3">
          <p className="font-medium">
            {why.allowed ? t("console.settings.users.yes") : t("console.settings.users.no")}
          </p>
          <p className="type-small text-muted">{named(why.summary)}</p>
          {why.decisive?.conditions.length ? (
            <p className="type-small mt-1 text-muted">
              {t("console.settings.users.needsRecord", {
                conditions: why.decisive.conditions
                  .map((c) => ACADEMORIX_CONDITIONS[c].label)
                  .join(t("console.settings.users.and")),
              })}
            </p>
          ) : null}
        </div>
        <section>
          <h3 className="type-label text-muted">{t("console.settings.users.everyGrant")}</h3>
          <ul className="mt-2 grid gap-2">
            {why.evaluated.length === 0 ? (
              <li className="type-small text-muted">{t("console.settings.users.noGrants")}</li>
            ) : null}
            {why.evaluated.map((e) => (
              <li key={e.grant.id} className="type-small">
                <span className="font-medium">{outcome(e.outcome)}:</span> {named(e.detail)}
              </li>
            ))}
          </ul>
        </section>
        {effective ? (
          <section>
            <h3 className="type-label text-muted">
              {t("console.settings.users.everything", { name: node?.name ?? "" })}
            </h3>
            <ul className="type-small mt-2 grid gap-1">
              {effective.list().filter(offered).length === 0 ? (
                <li className="text-muted">{t("console.settings.users.nothing")}</li>
              ) : null}
              {effective
                .list()
                .filter(offered)
                .map((p) => (
                  <li key={p}>
                    {ACADEMORIX_PERMISSIONS.info(p).label}
                    {effective.conditional.has(p)
                      ? t("console.settings.users.onlyWhen", {
                          conditions: effective.conditional
                            .get(p)!
                            .map((alt) =>
                              alt
                                .map((c) => ACADEMORIX_CONDITIONS[c].label)
                                .join(t("console.settings.users.and")),
                            )
                            .join(t("console.settings.users.or")),
                        })
                      : ""}
                  </li>
                ))}
            </ul>
          </section>
        ) : null}
      </div>
    </ResourceDrawer>
  );
}
