import { Fingerprint, Plus, Smartphone } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useState } from "react";

import { RowsSkeleton } from "@/components/dashboard/ui";
import { useI18n } from "@/components/i18n/i18n";
import { PasskeysCard, TwoFactorCard, useAddPasskey, usePasskeyList } from "@/routes/me-security";

import { dayMonthYear, methodActions, methodRows } from "./security-methods-model";

/*
 * The two ways to protect an account, enrolled in place (map S14): the passkey card, then the
 * two-step card, side by side from `lg` and stacked below. One method is enough: once either is set
 * up, the other is not offered here (it stays in Sign-in and security). Both journeys' security
 * steps use it, so a person never leaves the journey to enrol.
 */
export function SecurityCards({ passkeys, totp }: { passkeys: number; totp: boolean }) {
  const showPasskey = !(totp && passkeys === 0);
  const showTwoFactor = !(passkeys > 0 && !totp);
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {showPasskey ? <PasskeysCard once /> : null}
      {showTwoFactor ? <TwoFactorCard /> : null}
    </div>
  );
}

/**
 * Sign-in safety for a member already protected (ACA-2627, as the `Account` board): one full-width
 * row per method with the date it was added ("23 Nov 2026"), then two flat buttons, "Add a passkey"
 * and "Add a backup method". No success notice (the step's subtitle says it once) and no remove
 * action here: removing lives in Sign-in and security, behind its confirmation.
 */
export function ProtectedMethods({ totp }: { totp: boolean }) {
  const { t, locale } = useI18n();
  const list = usePasskeyList();
  const addPasskey = useAddPasskey();
  const [backup, setBackup] = useState(false);
  const rows = methodRows(list.data ?? [], totp);
  const actions = methodActions({ totp, passkeyAvailable: addPasskey.available });
  return (
    <div className="space-y-4">
      {list.isPending ? (
        <RowsSkeleton label={t("console.onb.security.methods")} rows={2} />
      ) : (
        <ul
          aria-label={t("console.onb.security.methods")}
          className="divide-y divide-separator rounded-surface border border-separator bg-surface"
        >
          {rows.map((row) => (
            <li key={row.id} className="flex min-h-14 items-center gap-3 px-4 py-3">
              <span
                aria-hidden
                className="grid size-9 shrink-0 place-items-center rounded-control bg-surface-secondary text-muted"
              >
                {row.kind === "passkey" ? (
                  <Fingerprint className="size-4" />
                ) : (
                  <Smartphone className="size-4" />
                )}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">
                  {row.kind === "passkey"
                    ? (row.name ?? t("auth.security.passkeyUnnamed"))
                    : t("auth.security.twoFactor")}
                </span>
                {row.kind === "totp" || row.addedAt ? (
                  <span className="type-small block text-muted tabular-nums">
                    {row.kind === "passkey"
                      ? t("auth.security.addedOn", { date: dayMonthYear(row.addedAt, locale) })
                      : t("auth.security.on")}
                  </span>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
      )}
      {actions.addPasskey || actions.addBackup ? (
        <div className="flex flex-wrap gap-2">
          {actions.addPasskey ? (
            <Button
              isPending={addPasskey.busy}
              variant="secondary"
              onPress={() => void addPasskey.register("")}
            >
              <Plus aria-hidden className="size-4" />
              {t("auth.security.addPasskey")}
            </Button>
          ) : null}
          {actions.addBackup && !backup ? (
            <Button variant="secondary" onPress={() => setBackup(true)}>
              <Plus aria-hidden className="size-4" />
              {t("console.onb.security.addBackup")}
            </Button>
          ) : null}
        </div>
      ) : null}
      {backup && actions.addBackup ? <TwoFactorCard /> : null}
      {addPasskey.codes}
      {addPasskey.dialog}
    </div>
  );
}
