import { isApiError, type WorkspaceSlugChange } from "@academorix/api";
import { useChangeWorkspaceSlug, useCustomDomains } from "@academorix/api/react";
import { normalizeWorkspaceSlug, workspaceSlugProblem } from "@academorix/domain";
import { useTenant } from "@academorix/tenancy";
import { Button, Description, FieldError, Input, Label, TextField } from "@heroui/react";
import { useState } from "react";

import { CopyValue, notify } from "@/components/platform";
import { useI18n } from "@/components/i18n/i18n";
import {
  movedWorkspaceUrl,
  workspaceAddress,
  workspaceAddressForms,
} from "@/functions/workspace-host.function";

import { ConfirmDialog } from "../crud";

/*
 * Settings → Domains → Workspace address (row 20.15, ADR 0014 §2): the academy's `<slug>.`
 * address and, for owners / admins, a change to a new slug (`PUT /tenancy/workspace-slug`). The
 * old address keeps leading here for 90 days. Who may change it is the server's answer — the
 * Domains list's `canManage` (the same `settings.tenant.edit`); the API decides on save.
 *
 * ACA-2155: the address in the environment's real form (the production-style `<slug>.<apex>`
 * where it has workspace hosts, else `?workspace=` with one line saying why), and the slug and
 * workspace ID to copy. The ID is the active tenant's, from the session (`useTenant`).
 */

export function WorkspaceAddressBody({ slug }: { slug: string | null }) {
  const { t, formatLocale } = useI18n();
  const domains = useCustomDomains();
  const workspaceId = useTenant().tenant?.id ?? null;
  const change = useChangeWorkspaceSlug();
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [done, setDone] = useState<WorkspaceSlugChange | null>(null);

  // `<slug>.<apex>`, or this console with `?workspace=` where there are no workspace hosts.
  const host = (s: string) => workspaceAddress(s).label;
  const problemText = (p: "invalid" | "reserved" | "taken") =>
    p === "reserved"
      ? t("console.settings.workspaceAddress.errReserved")
      : p === "taken"
        ? t("console.settings.workspaceAddress.errTaken")
        : t("console.settings.workspaceAddress.errInvalid");

  const review = () => {
    const next = normalizeWorkspaceSlug(value);
    const problem = workspaceSlugProblem(next);
    if (problem) return setError(problemText(problem));
    if (next === slug) return setError(null);
    setConfirm(next);
  };

  const save = async (next: string) => {
    try {
      // The hook adds the idempotency key.
      const r = await change.mutateAsync({ slug: next });
      setDone(r);
      setValue("");
      notify.success(t("console.settings.workspaceAddress.changed", { host: host(r.slug) }));
      // On the old address now: continue on the new one (same path).
      const to = movedWorkspaceUrl(window.location.href, r.slug);
      if (to) window.location.assign(to);
    } catch (e) {
      const field = isApiError(e) ? e.details.find((d) => d.field === "slug") : undefined;
      if (field)
        setError(
          problemText(
            field.message === "taken" || field.message === "reserved" ? field.message : "invalid",
          ),
        );
      else notify.apiError(e);
    }
  };

  const forms = slug ? workspaceAddressForms(slug) : null;
  const dateFormat = new Intl.DateTimeFormat(formatLocale, { dateStyle: "medium" });

  return (
    <div className="divide-y divide-separator">
      {forms ? (
        <div className="grid gap-3 px-4 py-4 sm:grid-cols-2 sm:px-5">
          <div className="space-y-1 sm:col-span-2">
            <CopyValue
              label={t("console.settings.specs.domains.address")}
              value={forms.current.url}
            />
            {forms.subdomain ? null : (
              <p className="type-small text-muted">
                {t("console.settings.workspaceAddress.queryForm", { host: forms.production })}
              </p>
            )}
          </div>
          <CopyValue label={t("console.settings.workspaceAddress.slug")} value={slug ?? ""} />
          {workspaceId ? (
            <CopyValue label={t("console.settings.workspaceAddress.id")} value={workspaceId} />
          ) : null}
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2 px-4 py-3 sm:px-5">
          <span className="type-small min-w-24 text-muted">
            {t("console.settings.specs.domains.address")}
          </span>
          <span className="min-w-0 flex-1 truncate font-mono" dir="ltr">
            —
          </span>
        </div>
      )}
      {done?.previousSlug && done.redirectUntil ? (
        <p className="type-small px-4 py-3 text-muted sm:px-5" role="status">
          {t("console.settings.workspaceAddress.redirecting", {
            old: host(done.previousSlug),
            date: dateFormat.format(new Date(done.redirectUntil)),
          })}
        </p>
      ) : null}
      {slug && domains.data?.canManage ? (
        <form
          aria-label={t("console.settings.workspaceAddress.changeLabel")}
          className="grid gap-3 px-4 py-4 sm:grid-cols-[1fr_auto] sm:items-start sm:px-5"
          onSubmit={(e) => {
            e.preventDefault();
            if (value.trim()) review();
          }}
        >
          <TextField
            isRequired
            isInvalid={error !== null}
            value={value}
            onChange={(v) => {
              setValue(v);
              setError(null);
            }}
          >
            <Label>{t("console.settings.workspaceAddress.label")}</Label>
            <Input autoCapitalize="none" dir="ltr" placeholder={slug} spellCheck={false} />
            <Description>{t("console.settings.workspaceAddress.help")}</Description>
            <FieldError>{error}</FieldError>
          </TextField>
          <Button
            className="sm:mt-6"
            isDisabled={!value.trim()}
            isPending={change.isPending}
            type="submit"
            variant="secondary"
          >
            {t("console.settings.workspaceAddress.change")}
          </Button>
        </form>
      ) : domains.data && !domains.data.canManage ? (
        <p className="type-small px-4 py-3 text-muted sm:px-5">
          {t("console.settings.workspaceAddress.ownersOnly")}
        </p>
      ) : null}

      <ConfirmDialog
        isOpen={confirm !== null}
        spec={
          confirm && slug
            ? {
                title: t("console.settings.workspaceAddress.confirmTitle", { host: host(confirm) }),
                body: t("console.settings.workspaceAddress.confirmBody", { old: host(slug) }),
                confirmLabel: t("console.settings.workspaceAddress.change"),
                tone: "default",
              }
            : null
        }
        onConfirm={async () => {
          if (confirm) await save(confirm);
        }}
        onOpenChange={(open) => !open && setConfirm(null)}
      />
    </div>
  );
}
