import { isApiError, newIdempotencyKey, type CustomDomainView } from "@academorix/api";
import {
  useAddCustomDomain,
  useCustomDomains,
  useRemoveCustomDomain,
  useVerifyCustomDomain,
} from "@academorix/api/react";
import { Button, FieldError, Input, Label, TextField } from "@heroui/react";
import { useState } from "react";

import { CopyValue, EmptyState, LifecycleChip, notify } from "@/components/platform";
import { useI18n } from "@/lib/i18n";

import { ConfirmDialog } from "../crud/confirm-dialog";
import { ErrorNote, RowsSkeleton } from "../ui";

/*
 * Settings → Domains → Custom domain (S.12, BL 3.1, TASKLIST 3.6): add a hostname the academy
 * owns (`POST /tenancy/domains`), copy the two DNS records it needs — a TXT record proving
 * ownership and a CNAME to Academorix — then "Check DNS" (`PUT …/verify`) until it is verified;
 * remove it any time (`DELETE`). Owners and admins (`settings.tenant.edit`) manage domains.
 */

export function CustomDomainsBody() {
  const { t, formatLocale } = useI18n();
  const list = useCustomDomains();
  const add = useAddCustomDomain();
  const verify = useVerifyCustomDomain();
  const remove = useRemoveCustomDomain();
  const [hostname, setHostname] = useState("");
  const [hostError, setHostError] = useState<string | null>(null);
  const [idem, setIdem] = useState(newIdempotencyKey);
  const [confirm, setConfirm] = useState<CustomDomainView | null>(null);
  const time = new Intl.DateTimeFormat(formatLocale, { dateStyle: "medium", timeStyle: "short" });

  if (list.isPending)
    return (
      <div className="p-4">
        <RowsSkeleton label={t("console.settings.domains.loading")} rows={2} />
      </div>
    );
  if (list.isError) return <ErrorNote error={list.error} onRetry={() => void list.refetch()} />;
  if (!list.data.canManage)
    return (
      <p className="type-small px-4 py-3 text-muted">{t("console.settings.domains.ownersOnly")}</p>
    );

  const submit = async () => {
    try {
      await add.mutateAsync({ hostname: hostname.trim(), idempotencyKey: idem });
      setHostname("");
      setIdem(newIdempotencyKey());
    } catch (e) {
      // The server names the field (`invalid` / `duplicate`): show it on the input.
      const field = isApiError(e) ? e.details.find((d) => d.field === "hostname") : undefined;
      if (field)
        setHostError(
          field.message === "duplicate"
            ? t("console.settings.domains.hostnameDuplicate")
            : t("console.settings.domains.hostnameInvalid"),
        );
      else notify.apiError(e);
    }
  };

  const check = async (d: CustomDomainView) => {
    try {
      const r = await verify.mutateAsync({ domainId: d.id });
      if (r.status === "verified")
        notify.success(t("console.settings.domains.verified", { host: r.hostname }));
      else
        notify.warning(
          t.dynamic(`console.settings.domains.problem.${r.lastProblem ?? "txt_missing"}`, ""),
        );
    } catch (e) {
      notify.apiError(e);
    }
  };

  return (
    <div className="divide-y divide-separator">
      {list.data.domains.length === 0 ? (
        <EmptyState
          className="py-6"
          pictogram="venue"
          title={t("console.settings.domains.none")}
          why={t("console.settings.domains.noneWhy")}
        />
      ) : (
        list.data.domains.map((d) => (
          <section key={d.id} aria-label={d.hostname} className="space-y-3 px-4 py-4 sm:px-5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="min-w-0 flex-1 truncate font-medium" dir="ltr">
                {d.hostname}
              </span>
              {d.status === "verified" ? (
                <>
                  <LifecycleChip
                    label={t("console.settings.domains.status.verified")}
                    status="active"
                  />
                  {d.tls === "active" ? (
                    <LifecycleChip
                      label={t("console.settings.domains.tls.active")}
                      status="active"
                    />
                  ) : d.tls === "pending_tls" ? (
                    <LifecycleChip
                      label={t("console.settings.domains.tls.pending")}
                      status="pending"
                    />
                  ) : d.tls === "failed" ? (
                    <LifecycleChip
                      label={t("console.settings.domains.tls.failed")}
                      status="inactive"
                    />
                  ) : (
                    <span className="type-small text-muted">
                      {t("console.settings.domains.tls.notConfigured")}
                    </span>
                  )}
                </>
              ) : (
                <LifecycleChip
                  label={t("console.settings.domains.status.pending")}
                  status="pending"
                />
              )}
            </div>
            {d.status === "pending" ? (
              <>
                <p className="type-small text-muted">
                  {t("console.settings.domains.instructions")}
                </p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <CopyValue label={t("console.settings.domains.txtName")} value={d.txtName} />
                  <CopyValue label={t("console.settings.domains.txtValue")} value={d.txtValue} />
                  <CopyValue label={t("console.settings.domains.cnameName")} value={d.hostname} />
                  <CopyValue
                    label={t("console.settings.domains.cnameValue")}
                    value={list.data.target}
                  />
                </div>
                {d.lastProblem ? (
                  <p className="type-small text-warning" role="status">
                    {t.dynamic(`console.settings.domains.problem.${d.lastProblem}`, d.lastProblem)}
                    {d.lastCheckedAt
                      ? ` ${t("console.settings.domains.checkedAt", {
                          time: time.format(new Date(d.lastCheckedAt)),
                        })}`
                      : ""}
                  </p>
                ) : null}
              </>
            ) : (
              <>
                <p className="type-small text-muted">
                  {t("console.settings.domains.verifiedOn", {
                    time: d.verifiedAt ? time.format(new Date(d.verifiedAt)) : "—",
                  })}
                </p>
                {d.tls === "failed" && d.tlsError && (
                  <p className="type-small text-warning" role="status">
                    {d.tlsError}
                  </p>
                )}
              </>
            )}
            <div className="flex flex-wrap gap-2">
              <Button
                isPending={verify.isPending && verify.variables?.domainId === d.id}
                size="sm"
                variant="secondary"
                onPress={() => void check(d)}
              >
                {t("console.settings.domains.check")}
              </Button>
              <Button
                aria-label={t("console.settings.domains.removeLabel", { host: d.hostname })}
                size="sm"
                variant="tertiary"
                onPress={() => setConfirm(d)}
              >
                {t("console.settings.domains.remove")}
              </Button>
            </div>
          </section>
        ))
      )}

      <form
        className="grid gap-3 px-4 py-4 sm:grid-cols-[1fr_auto] sm:items-end sm:px-5"
        onSubmit={(e) => {
          e.preventDefault();
          if (hostname.trim()) void submit();
        }}
      >
        <TextField
          isRequired
          isInvalid={hostError !== null}
          value={hostname}
          onChange={(v) => {
            setHostname(v);
            setHostError(null);
          }}
        >
          <Label>{t("console.settings.domains.hostname")}</Label>
          <Input
            dir="ltr"
            inputMode="url"
            placeholder={t("console.settings.domains.hostnamePlaceholder")}
          />
          <FieldError>{hostError}</FieldError>
        </TextField>
        <Button isDisabled={!hostname.trim()} isPending={add.isPending} type="submit">
          {t("console.settings.domains.add")}
        </Button>
      </form>

      <ConfirmDialog
        isOpen={confirm !== null}
        spec={
          confirm
            ? {
                title: t("console.settings.domains.removeTitle", { host: confirm.hostname }),
                body: t("console.settings.domains.removeBody"),
                confirmLabel: t("console.settings.domains.remove"),
              }
            : null
        }
        onConfirm={async () => {
          if (!confirm) return;
          try {
            await remove.mutateAsync({ domainId: confirm.id });
            notify.success(t("console.settings.domains.removed", { host: confirm.hostname }));
          } catch (e) {
            notify.apiError(e);
          }
        }}
        onOpenChange={(open) => !open && setConfirm(null)}
      />
    </div>
  );
}
