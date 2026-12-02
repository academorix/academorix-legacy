import { Key } from "@gravity-ui/icons";
import { Button, Chip, Spinner } from "@heroui/react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Navigate } from "react-router";

import { AuthFrame } from "@/components/auth/auth-frame";
import { useConsoleSession } from "@/components/console-session/console-session";
import { ConfirmDialog } from "@/components/dashboard/crud";
import { formatDate } from "@/components/dashboard/format";
import {
  accountsInOrder,
  canUnlinkAccount,
  linkedMethodKey,
  type LinkedAccountRow,
} from "@/components/dashboard/security/linked-accounts-model";
import { ErrorNote, RowsSkeleton } from "@/components/dashboard/ui";
import { useI18n } from "@/components/i18n/i18n";
import { notify } from "@/components/platform/notify";
import { identity } from "@/functions/identity.function";

import { DeleteAccountCard, LINKED_ACCOUNTS_KEY, Section, UaePassCard } from "./me-security";

/*
 * "Your account" (ACA-2852, `auth.academorix.com/account`): the person's own sign-in and account,
 * on the sign-in host, for someone who belongs to no academy yet (or no longer). Two things only:
 *
 *   Linked sign-ins   every way into the account (password, Google, Apple, UAE PASS …), with Unlink
 *                     for a linked provider while another method remains, and UAE PASS's link
 *                     card, which comes back to this page
 *   Delete account    the same request as the console's Sign-in & security, the app's and the
 *                     website's (`POST /identity/me/deletion`): type DELETE, and the dialog stays
 *                     open until the server answers. An academy owner's and an Ops operator's
 *                     refusals are paths, shown in place; on success every session ends here too
 *
 * Nothing here is academy data and no academy, tenant or scope is sent: the account is the session's.
 * Academy preferences (appearance, notifications, apps, privacy) stay in each academy's "Your
 * settings". The server decides what is allowed (it refuses unlinking the last method, deleting an
 * owner's account); the buttons only hide what the server would refuse. A signed-out visitor goes to
 * sign-in and comes back here.
 */

/** The linked sign-ins card: the list, Unlink behind a confirmation, and UAE PASS's link card below. */
function LinkedSignIns() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const accounts = useQuery({
    queryKey: LINKED_ACCOUNTS_KEY,
    queryFn: () => identity.listLinkedAccounts(),
  });
  const [asking, setAsking] = useState<LinkedAccountRow | null>(null);
  const rows = accountsInOrder(accounts.data ?? []);
  const askingName = asking ? t.dynamic(linkedMethodKey(asking.provider), asking.provider) : "";

  /** The dialog stays open until identity answers; a refusal (the last method, a stale session) keeps it open. */
  async function unlink() {
    if (!asking) return;
    try {
      await identity.unlinkAccount(asking.id);
    } catch (e) {
      notify.danger(t("auth.security.error"));
      throw e;
    }
    setAsking(null);
    notify.success(t("auth.account.linked.unlinked"));
    await qc.invalidateQueries({ queryKey: LINKED_ACCOUNTS_KEY });
  }

  return (
    <>
      <Section
        body={t("auth.account.linked.body")}
        icon={<Key aria-hidden className="size-5" />}
        title={t("auth.account.linked.title")}
      >
        {accounts.isPending ? (
          <RowsSkeleton label={t("auth.account.linked.title")} rows={2} />
        ) : accounts.isError ? (
          <ErrorNote error={accounts.error} onRetry={() => void accounts.refetch()} />
        ) : rows.length === 0 ? (
          <p className="type-small text-muted">{t("auth.account.linked.empty")}</p>
        ) : (
          <ul className="divide-y divide-separator" data-testid="linked-sign-ins">
            {rows.map((row) => {
              const name = t.dynamic(linkedMethodKey(row.provider), row.provider);
              return (
                <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <span className="flex min-w-0 flex-col gap-1">
                    <span className="wrap-break-word type-small font-semibold">{name}</span>
                    {row.createdAt ? (
                      <span className="type-caption text-muted">
                        {t("auth.uaePass.linkedOn", { date: formatDate(row.createdAt) })}
                      </span>
                    ) : null}
                  </span>
                  {canUnlinkAccount(row, rows) ? (
                    <Button
                      aria-label={`${t("auth.uaePass.unlink")}: ${name}`}
                      size="sm"
                      variant="danger-soft"
                      onPress={() => setAsking(row)}
                    >
                      {t("auth.uaePass.unlink")}
                    </Button>
                  ) : rows.length === 1 ? (
                    <Chip size="sm" variant="soft">
                      <Chip.Label>{t("auth.account.linked.onlyOne")}</Chip.Label>
                    </Chip>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </Section>
      <UaePassCard returnPath="/account" />
      <ConfirmDialog
        isOpen={asking !== null}
        spec={{
          title: t("auth.account.linked.unlinkTitle", { method: askingName }),
          body: t("auth.account.linked.unlinkBody", { method: askingName }),
          confirmLabel: t("auth.uaePass.unlink"),
          tone: "danger",
        }}
        onConfirm={unlink}
        onOpenChange={(open) => {
          if (!open) setAsking(null);
        }}
      />
    </>
  );
}

/** The page: signed out goes to sign-in and back; signed in shows the two cards in the auth frame. */
export default function AccountPage() {
  const { t } = useI18n();
  const { me, status } = useConsoleSession();

  if (status === "signed_out") return <Navigate replace to="/sign-in?next=%2Faccount" />;

  return (
    <AuthFrame context="signin" docTitle={t("auth.account.docTitle")} wide>
      <div className="space-y-6" data-testid="account-page">
        <header className="space-y-2">
          {me?.user.email ? (
            <p className="type-small text-muted">
              <bdi dir="ltr">{me.user.email}</bdi>
            </p>
          ) : null}
          <h1 className="type-h3">{t("auth.account.title")}</h1>
          <p className="type-small text-muted">{t("auth.account.subtitle")}</p>
        </header>
        {status === "ready" ? (
          <>
            <LinkedSignIns />
            <DeleteAccountCard />
          </>
        ) : (
          <p className="flex items-center gap-2 type-small text-muted" role="status">
            <Spinner aria-hidden size="sm" />
            {t("auth.account.loading")}
          </p>
        )}
      </div>
    </AuthFrame>
  );
}
