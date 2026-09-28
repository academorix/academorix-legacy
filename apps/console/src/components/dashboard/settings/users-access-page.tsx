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
import { Button, Chip, toast } from "@heroui/react";
import { useMemo, useState } from "react";

import { useAllowed } from "../athletes/use-allowed";
import { Bound } from "../commerce/kit";
import type { FieldValue, FormField, FormValues } from "../crud/types";
import { OverlayForm, OverlaySheet, ResourceDrawer } from "../drawer";
import { initialsOf } from "../labels";
import { useConsoleList, type StaffRecord } from "../refine";
import { InitialsAvatar, RowsSkeleton } from "../ui";
import {
  accessPeople,
  accessStore,
  ensureAccessSeed,
  useAccessGrants,
  type AccessPerson,
} from "./access-store";
import { SettingsCard, SettingsPage, SettingsRow, SettingsRows } from "./kit";

/*
 * Settings → Users & access: every staff member with their grants (role @ scope), drawers to
 * add / edit / revoke a grant, and "Explain access" — iam's own explanation of why a person
 * may or may not do something at a scope. Grants are fixture-backed (access-store.ts);
 * decisions come only from @academorix/iam.
 */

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

const STATUS_WORD = { active: null, scheduled: "starts later", expired: "expired" } as const;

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
  const status = grantStatus(grant, now);
  const what = grant.role
    ? roleLabel(grant.role)
    : ACADEMORIX_PERMISSIONS.info(grant.permission!).label;
  const conds = (grant.conditions ?? []).map((c) => ACADEMORIX_CONDITIONS[c].label).join(", ");
  const text = `${what} @ ${scopeName(scopes, grant.scopePath)}${conds ? ` · ${conds}` : ""}`;
  const word = STATUS_WORD[status];
  return (
    <button
      aria-label={`Edit grant: ${text}${word ? ` (${word})` : ""}`}
      className="rounded-full disabled:cursor-default"
      disabled={disabled}
      type="button"
      onClick={onPress}
    >
      <Chip color={status === "active" ? "default" : "warning"} size="sm" variant="soft">
        <Chip.Label>
          {text}
          {word ? ` — ${word}` : ""}
          {grant.expiresAt && status === "active" ? ` — until ${grant.expiresAt.slice(0, 10)}` : ""}
        </Chip.Label>
      </Chip>
    </button>
  );
}

export function UsersAccessContent() {
  const staff = useConsoleList<StaffRecord>("staff");
  const { scopes, root } = useScopes();
  ensureAccessSeed(staff.data, scopes, root?.path ?? null);
  const grants = useAccessGrants();
  const people = useMemo(() => accessPeople(staff.data), [staff.data]);
  const canManage = useAllowed("users-access", "create");
  const [drawer, setDrawer] = useState<Drawer | null>(null);
  const [now] = useState(() => new Date());

  return (
    <SettingsPage
      description="Who can do what, where. A grant gives a role on a part of your structure and covers everything below it; conditions and an end date narrow it."
      title="Users & access"
    >
      <SettingsCard
        flush
        helper="Grants are per scope: a branch manager's grant covers their branches only."
        title="Staff"
      >
        {!staff.data ? (
          <div className="p-4">
            <RowsSkeleton label="Loading staff" rows={4} />
          </div>
        ) : (
          <SettingsRows>
            {people.map((p) => {
              const mine = grants.filter((g) => g.subjectId === p.userId);
              return (
                <SettingsRow
                  key={p.userId}
                  description={
                    <span className="mt-1 flex flex-wrap gap-1.5">
                      {mine.length === 0 ? <span>No access yet</span> : null}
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
                        Explain access
                      </Button>
                      {canManage ? (
                        <Button
                          size="sm"
                          variant="secondary"
                          onPress={() => setDrawer({ kind: "grant", person: p, grant: null })}
                        >
                          Add grant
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
      <SettingsCard
        flush
        helper="Roles are coded in @academorix/iam; custom roles arrive later."
        title="Roles"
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
        ariaLabel={drawer?.kind === "explain" ? "Explain access" : "Grant access"}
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
  const [values, setValues] = useState<FormValues>(initial);
  const [errors, setErrors] = useState<string[]>([]);
  const dirty = JSON.stringify(values) !== JSON.stringify(initial);
  const id = "iam-grant-form";

  const fields: FormField<FormValues>[] = [
    {
      name: "role",
      label: "Role",
      kind: "select",
      required: true,
      options: STAFF_ROLE_KEYS.map((r) => ({ id: r, label: ACADEMORIX_ROLES[r].label })),
    },
    { name: "scope", label: "Where", kind: "scope", required: true },
    {
      name: "conditions",
      label: "Only for (optional)",
      kind: "multiselect",
      options: CONDITION_OPTIONS,
    },
    { name: "expiresAt", label: "Ends on (optional)", kind: "date" },
    { name: "note", label: "Note", kind: "textarea" },
  ];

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
      primary={{ label: grant ? "Save grant" : "Add grant", form: id }}
      secondary={
        grant
          ? [
              {
                label: "Revoke",
                variant: "danger-soft",
                onPress: () => {
                  accessStore.revoke(grant.id);
                  toast.success(`Revoked ${roleLabel(grant.role ?? "")} for ${person.name}`);
                  onDone();
                },
              },
            ]
          : undefined
      }
      subtitle="The grant covers the chosen scope and everything under it."
      title={grant ? `Edit ${person.name}'s grant` : `Give ${person.name} access`}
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
          if (problems.length) return;
          if (grant) accessStore.update(grant.id, g);
          else accessStore.add(g);
          toast.success(grant ? "Grant saved" : `Access given to ${person.name}`);
          onDone();
        }}
      >
        <div className="grid gap-4">
          {fields.map((f) => (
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
        </div>
      </OverlayForm>
    </ResourceDrawer>
  );
}

// --- explain --------------------------------------------------------------------------------------

const PERMISSION_OPTIONS = ACADEMORIX_PERMISSIONS.groups().flatMap((g) =>
  g.permissions.map((p) => ({ id: p.key, label: `${g.group} — ${p.label}` })),
);

const OUTCOME_WORD: Record<string, string> = {
  allowed: "Allows",
  expired: "Expired",
  scheduled: "Not started",
  "out-of-scope": "Out of scope",
  "no-permission": "Doesn't include it",
  "condition-failed": "Condition not met",
  "unknown-role": "Unknown role",
  "other-subject": "Someone else",
};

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
  const [permission, setPermission] = useState<AcademorixPermission>("athletes.edit");
  const [scopeId, setScopeId] = useState<string | null>(root?.id ?? null);
  const node = scopes.find((n) => n.id === scopeId) ?? root;
  const subject = { id: person.userId };
  const object = node ? { type: "scope", id: node.id, scopePath: node.path } : null;
  const why = academorixIam.explain(grants, subject, permission, object);
  // iam explains in scope paths; show the tenant's names instead.
  const byLength = [...scopes].sort((a, b) => b.path.length - a.path.length);
  const named = (text: string) => byLength.reduce((t, n) => t.split(n.path).join(n.name), text);
  const effective = node
    ? academorixIam.resolvePermissions(grants, node.path, { subjectId: person.userId })
    : null;

  return (
    <ResourceDrawer
      hideCancel
      subtitle="Why this person can or can't do something, and where."
      title={`Explain ${person.name}'s access`}
    >
      <div className="grid gap-4">
        <Bound
          field={{
            name: "permission",
            label: "Can they…",
            kind: "select",
            options: PERMISSION_OPTIONS,
          }}
          value={permission}
          onChange={(v) =>
            typeof v === "string" && ACADEMORIX_PERMISSIONS.has(v) && setPermission(v)
          }
        />
        <Bound
          field={{ name: "scope", label: "At", kind: "scope" }}
          value={scopeId}
          onChange={(v) => setScopeId(typeof v === "string" ? v : null)}
        />
        <div aria-live="polite" className="rounded-lg bg-surface-secondary p-3">
          <p className="font-medium">{why.allowed ? "Yes" : "No"}</p>
          <p className="type-small text-muted">{named(why.summary)}</p>
          {why.decisive?.conditions.length ? (
            <p className="type-small mt-1 text-muted">
              Needs a matching record: the server checks each{" "}
              {why.decisive.conditions.map((c) => ACADEMORIX_CONDITIONS[c].label).join(" and ")}.
            </p>
          ) : null}
        </div>
        <section>
          <h3 className="type-label text-muted">Every grant</h3>
          <ul className="mt-2 grid gap-2">
            {why.evaluated.length === 0 ? (
              <li className="type-small text-muted">No grants.</li>
            ) : null}
            {why.evaluated.map((e) => (
              <li key={e.grant.id} className="type-small">
                <span className="font-medium">{OUTCOME_WORD[e.outcome] ?? e.outcome}:</span>{" "}
                {named(e.detail)}
              </li>
            ))}
          </ul>
        </section>
        {effective ? (
          <section>
            <h3 className="type-label text-muted">Everything they can do at {node?.name}</h3>
            <ul className="type-small mt-2 grid gap-1">
              {effective.list().length === 0 ? <li className="text-muted">Nothing.</li> : null}
              {effective.list().map((p) => (
                <li key={p}>
                  {ACADEMORIX_PERMISSIONS.info(p).label}
                  {effective.conditional.has(p)
                    ? ` (only ${effective.conditional
                        .get(p)!
                        .map((alt) => alt.map((c) => ACADEMORIX_CONDITIONS[c].label).join(" and "))
                        .join(" or ")})`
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
