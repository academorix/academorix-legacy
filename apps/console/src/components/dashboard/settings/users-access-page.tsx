import { isApiError, newIdempotencyKey, type AccessGrantView } from "@academorix/api";
import {
  useAccessGrants,
  useChangeAccessGrant,
  useGiveAccessGrant,
  useRevokeAccessGrant,
} from "@academorix/api/react";
import type { ScopeNode } from "@academorix/domain";
import {
  ACADEMORIX_CONDITIONS,
  ACADEMORIX_PERMISSIONS,
  ACADEMORIX_ROLES,
  academorixIam,
  grantStatus,
  STAFF_ROLE_KEYS,
  type AcademorixCondition,
  type AcademorixGrant,
  type AcademorixPermission,
  type AcademorixRole,
} from "@academorix/iam";
import { useTenancyContext } from "@academorix/tenancy";
import { Button, Chip } from "@heroui/react";
import { notify } from "@/components/platform/notify";
import { useMemo, useState } from "react";

import { useConsoleSession } from "@/lib/console-session";
import { useT } from "@/lib/i18n";

import { useAllowed } from "../athletes/use-allowed";
import { Bound } from "../commerce/kit";
import type { FieldValue, FormField, FormValues } from "../crud/types";
import { OverlayForm, OverlaySheet, ResourceDrawer } from "../drawer";
import { initialsOf } from "../labels";
import { useConsoleList, type StaffRecord } from "../refine";
import { ErrorNote, InitialsAvatar, RowsSkeleton } from "../ui";
import { isPlanLimitFailure, UpgradePrompt } from "../plan/upgrade-prompt";
import { ComingSoonCard, SettingsCard, SettingsPage, SettingsRow, SettingsRows } from "./kit";

/*
 * Settings → Users & access: everyone with access, with their grants (role @ scope), drawers to
 * give / edit / revoke a grant, and "Explain access" — iam's own explanation of why a person
 * may or may not do something at a scope. Grants are the iam service's (`/iam/grants`);
 * decisions come only from @academorix/iam.
 *
 * Who is listed: everyone holding a grant, plus staff records without one. Names and emails
 * come from the staff list when the backend serves it (it doesn't yet — see MODULE_FLAGS.staff);
 * otherwise a person shows as "Staff member". Inviting by email needs a backend endpoint that
 * doesn't exist yet: the page says so instead of pretending.
 */

interface AccessPerson {
  userId: string;
  name: string;
  email: string | null;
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
  | { kind: "explain"; person: AccessPerson };

const roleLabel = (r: string) =>
  academorixIam.isRole(r) ? ACADEMORIX_ROLES[r].label : r.replace(/_/g, " ");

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
      <Chip color={status === "active" ? "default" : "warning"} size="sm" variant="soft">
        <Chip.Label>
          {text}
          {word ? ` — ${word}` : ""}
          {grant.expiresAt && status === "active"
            ? t("console.settings.users.until", { date: grant.expiresAt.slice(0, 10) })
            : ""}
        </Chip.Label>
      </Chip>
    </button>
  );
}

export function UsersAccessContent() {
  const t = useT();
  const me = useConsoleSession().me;
  const staff = useConsoleList<StaffRecord>("staff");
  const { scopes, root } = useScopes();
  const list = useAccessGrants();
  const grants = useMemo(() => (list.data ?? []).map(toIamGrant), [list.data]);
  const people = useMemo<AccessPerson[]>(() => {
    const known = new Map<string, AccessPerson>();
    for (const s of staff.data ?? [])
      known.set(s.staff.userId as string, {
        userId: s.staff.userId as string,
        name: s.staff.displayName,
        email: s.email,
      });
    if (me)
      known.set(me.user.id as string, {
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
  const canManage = useAllowed("users-access", "create");
  const [drawer, setDrawer] = useState<Drawer | null>(null);
  const [now] = useState(() => new Date());

  return (
    <SettingsPage
      description={t("console.settings.users.description")}
      title={t("console.settings.users.title")}
    >
      <SettingsCard
        flush
        helper={t("console.settings.users.staffHelper")}
        title={t("console.settings.users.staffTitle")}
      >
        {list.isPending ? (
          <div className="p-4">
            <RowsSkeleton label={t("console.settings.users.loadingStaff")} rows={4} />
          </div>
        ) : list.isError ? (
          <ErrorNote error={list.error} onRetry={() => void list.refetch()} />
        ) : people.length === 0 ? (
          <p className="type-small px-4 py-6 text-center text-muted">
            {t("console.users.noPeople")}
          </p>
        ) : (
          <SettingsRows>
            {people.map((p) => {
              const mine = grants.filter((g) => g.subjectId === p.userId);
              return (
                <SettingsRow
                  key={p.userId}
                  description={
                    <span className="mt-1 flex flex-wrap gap-1.5">
                      {mine.length === 0 ? (
                        <span>{t("console.settings.users.noAccess")}</span>
                      ) : null}
                      {mine.map((g) => (
                        <GrantChip
                          key={g.id}
                          disabled={!canManage}
                          grant={g}
                          now={now}
                          scopes={scopes}
                          onPress={() => setDrawer({ kind: "grant", person: p, grant: g })}
                        />
                      ))}
                    </span>
                  }
                  icon={<InitialsAvatar text={initialsOf(p.name)} />}
                  label={p.name}
                  trailing={
                    <span className="flex shrink-0 gap-2">
                      <Button
                        size="sm"
                        variant="tertiary"
                        onPress={() => setDrawer({ kind: "explain", person: p })}
                      >
                        {t("console.settings.users.explain")}
                      </Button>
                      {canManage ? (
                        <Button
                          size="sm"
                          variant="secondary"
                          onPress={() => setDrawer({ kind: "grant", person: p, grant: null })}
                        >
                          {t("console.settings.users.addGrant")}
                        </Button>
                      ) : null}
                    </span>
                  }
                />
              );
            })}
          </SettingsRows>
        )}
      </SettingsCard>
      <ComingSoonCard title={t("console.users.inviteTitle")}>
        {t("console.users.inviteBody")}
      </ComingSoonCard>
      <SettingsCard
        flush
        helper={t("console.settings.users.rolesHelper")}
        title={t("console.settings.users.rolesTitle")}
      >
        <SettingsRows>
          {STAFF_ROLE_KEYS.map((r) => (
            <SettingsRow
              key={r}
              description={ACADEMORIX_ROLES[r].description}
              label={ACADEMORIX_ROLES[r].label}
            />
          ))}
        </SettingsRows>
      </SettingsCard>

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
        ) : null}
      </OverlaySheet>
    </SettingsPage>
  );
}

// --- add / edit / revoke ------------------------------------------------------------------------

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
    expiresAt: grant?.expiresAt?.slice(0, 10) ?? null,
    note: grant?.note ?? "",
  };
  const t = useT();
  const [values, setValues] = useState<FormValues>(initial);
  const [errors, setErrors] = useState<string[]>([]);
  const [refused, setRefused] = useState<string | null>(null);
  const [planLimited, setPlanLimited] = useState(false);
  const give = useGiveAccessGrant();
  const change = useChangeAccessGrant();
  const revoke = useRevokeAccessGrant();
  const [idem] = useState(newIdempotencyKey);
  const dirty = JSON.stringify(values) !== JSON.stringify(initial);
  const id = "iam-grant-form";

  const fields: FormField<FormValues>[] = [
    {
      name: "role",
      label: t("console.settings.users.role"),
      kind: "select",
      required: true,
      options: STAFF_ROLE_KEYS.map((r) => ({ id: r, label: ACADEMORIX_ROLES[r].label })),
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
  const shown = grant ? fields.filter((f) => f.name !== "role" && f.name !== "scope") : fields;

  const toGrant = (): Omit<AcademorixGrant, "id"> => {
    const path = scopes.find((n) => n.id === values.scope)?.path ?? "";
    const exp =
      typeof values.expiresAt === "string" && values.expiresAt
        ? `${values.expiresAt}T23:59:59Z`
        : null;
    return {
      subjectId: person.userId,
      role: values.role as AcademorixRole,
      scopePath: path,
      conditions: (values.conditions as AcademorixCondition[] | null) ?? [],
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
          const problems = academorixIam.validateGrant({
            ...g,
            id: grant?.id ?? "new",
          } as AcademorixGrant);
          setErrors(problems);
          setRefused(null);
          if (problems.length) return;
          try {
            if (grant)
              await change.mutateAsync({
                idempotencyKey: idem,
                id: grant.id,
                expiresAt: g.expiresAt ?? null,
                note: g.note ?? null,
                conditions: [...(g.conditions ?? [])],
              });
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
            planLimited ? (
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
            options: PERMISSION_OPTIONS,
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
        <div aria-live="polite" className="rounded-lg bg-surface-secondary p-3">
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
              {effective.list().length === 0 ? (
                <li className="text-muted">{t("console.settings.users.nothing")}</li>
              ) : null}
              {effective.list().map((p) => (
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
