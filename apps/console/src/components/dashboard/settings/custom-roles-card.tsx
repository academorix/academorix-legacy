import { isApiError, newIdempotencyKey, type CustomRoleView } from "@academorix/api";
import {
  useCreateCustomRole,
  useCustomRoles,
  useDeleteCustomRole,
  useUpdateCustomRole,
} from "@academorix/api/react";
import { API_KEY_GROUPS, ACADEMORIX_ROLES, academorixIam } from "@academorix/iam";
import { Plus } from "@gravity-ui/icons";
import { Button, Chip } from "@heroui/react";
import { useState } from "react";

import { notify } from "@/components/platform/notify";
import { useT } from "@/lib/i18n";

import { useAllowed } from "../athletes/use-allowed";
import { Bound } from "../commerce/kit";
import { ConfirmDialog } from "../crud/confirm-dialog";
import type { FieldValue, FormField, FormValues } from "../crud/types";
import { OverlayForm, OverlaySheet, ResourceDrawer } from "../drawer";
import { ErrorNote, RowsSkeleton } from "../ui";
import { SettingsCard, SettingsRow, SettingsRows } from "./kit";

/*
 * Settings → Users & access → Roles → Custom roles (E22, ADR 0032): the academy's own roles,
 * built from the same permission groups scoped API keys use, each at Manage or View. A custom
 * role never holds a restricted permission (medical, safeguarding, audit reveal, messages
 * oversee) or access management, and never more than its author holds; the server enforces all
 * of it and its words are shown as the error. A role in use can't be deleted.
 */

const NONE = "none";

/** Role id (`built-in` key or `custom:rol_…`) to its words; custom names come from the list. */
export function useRoleLabel() {
  const t = useT();
  const roles = useCustomRoles().data;
  return (r: string) => {
    if (r.startsWith("custom:")) {
      const found = roles?.find((x) => `custom:${x.id}` === r);
      return found ? found.name : t("console.settings.roles.custom.unknown");
    }
    return academorixIam.isRole(r) ? ACADEMORIX_ROLES[r].label : r.replace(/_/g, " ");
  };
}

type Translate = ReturnType<typeof useT>;

const groupLabel = (t: Translate, id: string) =>
  t.dynamic(
    `console.settings.apiKeys.group.${id}`,
    API_KEY_GROUPS.find((g) => g.id === id)?.label ?? id,
  );

export function CustomRolesCard() {
  const t = useT();
  const roles = useCustomRoles();
  const remove = useDeleteCustomRole();
  const canManage = useAllowed("users-access", "create");
  const [editing, setEditing] = useState<CustomRoleView | "new" | null>(null);
  const [deleting, setDeleting] = useState<CustomRoleView | null>(null);

  return (
    <SettingsCard
      flush
      action={
        canManage ? (
          <Button size="sm" variant="secondary" onPress={() => setEditing("new")}>
            <Plus aria-hidden className="size-4" />
            {t("console.settings.roles.custom.create")}
          </Button>
        ) : null
      }
      helper={t("console.settings.roles.custom.helper")}
      title={t("console.settings.roles.custom.title")}
    >
      {roles.isPending ? (
        <div className="p-4">
          <RowsSkeleton label={t("console.settings.roles.custom.loading")} rows={2} />
        </div>
      ) : roles.isError ? (
        <ErrorNote error={roles.error} onRetry={() => void roles.refetch()} />
      ) : roles.data.length === 0 ? (
        <p className="type-small px-4 py-6 text-center text-muted">
          {t("console.settings.roles.custom.none")}
        </p>
      ) : (
        <SettingsRows>
          {roles.data.map((r) => (
            <SettingsRow
              key={r.id}
              description={
                <span className="mt-1 flex flex-col gap-2">
                  {r.description ? <span>{r.description}</span> : null}
                  <span className="flex flex-wrap gap-1.5">
                    {Object.entries(r.groups).map(([g, level]) => (
                      <Chip key={g} size="sm" variant="soft">
                        <Chip.Label>
                          {t("console.settings.users.roleCan", {
                            group: groupLabel(t, g),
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
              label={r.name}
              trailing={
                <span className="flex items-center gap-2">
                  <span className="type-small text-muted">
                    {t("console.settings.roles.custom.members", { count: r.memberCount })}
                  </span>
                  {canManage ? (
                    <>
                      <Button
                        aria-label={t("console.settings.roles.custom.editLabel", { name: r.name })}
                        size="sm"
                        variant="tertiary"
                        onPress={() => setEditing(r)}
                      >
                        {t("console.settings.roles.custom.edit")}
                      </Button>
                      <Button
                        aria-label={t("console.settings.roles.custom.deleteLabel", {
                          name: r.name,
                        })}
                        size="sm"
                        variant="danger-soft"
                        onPress={() => setDeleting(r)}
                      >
                        {t("console.settings.roles.custom.delete")}
                      </Button>
                    </>
                  ) : null}
                </span>
              }
            />
          ))}
        </SettingsRows>
      )}

      <OverlaySheet
        ariaLabel={t("console.settings.roles.custom.title")}
        isOpen={editing !== null}
        size="md"
        onOpenChange={(open) => !open && setEditing(null)}
      >
        {editing ? (
          <RoleDrawer role={editing === "new" ? null : editing} onDone={() => setEditing(null)} />
        ) : null}
      </OverlaySheet>

      <ConfirmDialog
        isOpen={deleting !== null}
        spec={
          deleting
            ? {
                title: t("console.settings.roles.custom.deleteTitle", { name: deleting.name }),
                body:
                  deleting.memberCount > 0
                    ? t("console.settings.roles.custom.deleteInUse", {
                        count: deleting.memberCount,
                      })
                    : t("console.settings.roles.custom.deleteBody"),
                confirmLabel: t("console.settings.roles.custom.delete"),
                tone: "danger",
              }
            : null
        }
        onConfirm={async () => {
          if (!deleting) return;
          try {
            await remove.mutateAsync(deleting.id);
            notify.success(t("console.settings.roles.custom.deleted", { name: deleting.name }));
          } catch (e) {
            // A role in use is refused by the server, in words that say who holds it.
            notify.apiError(e);
          }
        }}
        onOpenChange={(open) => !open && setDeleting(null)}
      />
    </SettingsCard>
  );
}

function RoleDrawer({ role, onDone }: { role: CustomRoleView | null; onDone: () => void }) {
  const t = useT();
  const create = useCreateCustomRole();
  const update = useUpdateCustomRole();
  const [idem] = useState(newIdempotencyKey);
  const [name, setName] = useState(role?.name ?? "");
  const [description, setDescription] = useState(role?.description ?? "");
  const [levels, setLevels] = useState<Record<string, string>>(() => ({ ...role?.groups }));
  const [refused, setRefused] = useState<string | null>(null);
  const id = "custom-role-form";

  const levelOptions = [
    { id: NONE, label: t("console.settings.apiKeys.level.none") },
    { id: "read", label: t("console.settings.apiKeys.level.read") },
    { id: "full", label: t("console.settings.apiKeys.level.full") },
  ];
  const fields: FormField<FormValues>[] = [
    { name: "name", label: t("console.settings.roles.custom.name"), kind: "text", required: true },
    {
      name: "description",
      label: t("console.settings.roles.custom.description"),
      kind: "textarea",
    },
    ...API_KEY_GROUPS.map((g): FormField<FormValues> => ({
      name: `perm:${g.id}`,
      label: groupLabel(t, g.id),
      kind: "select",
      options: levelOptions,
    })),
  ];
  const values: FormValues = {
    name,
    description,
    ...Object.fromEntries(API_KEY_GROUPS.map((g) => [`perm:${g.id}`, levels[g.id] ?? NONE])),
  };
  const groups = Object.fromEntries(Object.entries(levels).filter(([, v]) => v !== NONE));
  const ready = name.trim().length >= 2 && Object.keys(groups).length > 0;
  const dirty =
    name !== (role?.name ?? "") ||
    description !== (role?.description ?? "") ||
    JSON.stringify(groups) !== JSON.stringify(role?.groups ?? {});

  const change = (field: string, v: FieldValue) => {
    if (field === "name") setName(String(v ?? ""));
    else if (field === "description") setDescription(String(v ?? ""));
    else if (field.startsWith("perm:"))
      setLevels((s) => ({ ...s, [field.slice("perm:".length)]: String(v ?? NONE) }));
  };

  return (
    <ResourceDrawer
      primary={{
        label: role
          ? t("console.settings.roles.custom.save")
          : t("console.settings.roles.custom.create"),
        form: id,
        isDisabled: !ready,
      }}
      subtitle={t("console.settings.roles.custom.drawerSubtitle")}
      title={
        role
          ? t("console.settings.roles.custom.editTitle", { name: role.name })
          : t("console.settings.roles.custom.createTitle")
      }
    >
      <OverlayForm
        id={id}
        isDirty={dirty}
        onSubmit={async () => {
          if (!ready) return;
          setRefused(null);
          try {
            if (role)
              await update.mutateAsync({
                idempotencyKey: idem,
                id: role.id,
                name: name.trim(),
                description: description.trim() || null,
                groups,
              });
            else
              await create.mutateAsync({
                idempotencyKey: idem,
                name: name.trim(),
                description: description.trim() || null,
                groups,
              });
          } catch (e) {
            setRefused(isApiError(e) ? e.message : t("console.settings.users.saveFailed"));
            return;
          }
          notify.success(t("console.settings.roles.custom.saved", { name: name.trim() }));
          onDone();
        }}
      >
        <div className="grid gap-4">
          <p className="type-small text-muted">{t("console.settings.roles.custom.limits")}</p>
          {fields.map((f) => (
            <Bound
              key={f.name}
              field={f}
              value={values[f.name] ?? null}
              onChange={(v: FieldValue) => change(f.name, v)}
            />
          ))}
          {refused ? (
            <p className="type-small text-danger" role="alert">
              {refused}
            </p>
          ) : null}
        </div>
      </OverlayForm>
    </ResourceDrawer>
  );
}
