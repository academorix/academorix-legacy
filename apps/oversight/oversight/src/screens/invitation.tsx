import type { InvitationLookup } from "@academorix/oversight-api";
import { useInvitation } from "@academorix/oversight-api/react";
import { ArrowRightToSquare } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useParams } from "react-router";

import { EnvironmentStrip } from "@/components/environment-strip/environment-strip";
import { Loading, LoadError } from "@/components/kit/kit";
import { PoweredBy } from "@/components/powered-by/powered-by";
import { LanguageMenu, ThemeToggle } from "@/components/preferences/preferences";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { invitationAcceptUrl, signInStartUrl } from "@/functions/signin-url.function";

/*
 * `/invitation/:token` (spec 7.8.3): what an invitation link says, before anything is accepted. Public,
 * and it names nobody: the authority, the role and the domain of the invited address. Open: Continue goes
 * to the Academorix sign-in host through the Worker (`/auth/invitation`), where the invited person
 * confirms their account and adds a passkey (the invitation is accepted there: it needs the account's own
 * sign-in, and an invitee has no session here yet) and comes back to sign in. Expired, used and unknown
 * are states with their own words and who to ask; none offers to guess a token.
 */

function Body({ lookup, token }: { lookup: InvitationLookup; token: string }) {
  const { t, td } = useI18n();
  const fmt = useFmt();
  if (lookup.state === "unknown")
    return (
      <>
        <h1 className="type-page-title">{t("oversight.auth.invitation.unknown.title")}</h1>
        <p className="text-muted">{t("oversight.auth.invitation.unknown.body")}</p>
      </>
    );
  if (lookup.state === "used")
    return (
      <>
        <h1 className="type-page-title">{t("oversight.auth.invitation.used.title")}</h1>
        <p className="text-muted">{t("oversight.auth.invitation.used.body")}</p>
        <div>
          <Button
            size="lg"
            variant="primary"
            onPress={() => window.location.assign(signInStartUrl("/"))}
          >
            <ArrowRightToSquare aria-hidden className="size-4 rtl:-scale-x-100" />
            {t("oversight.auth.signedOut.cta")}
          </Button>
        </div>
      </>
    );
  const authority = lookup.authority.shortName;
  if (lookup.state === "expired")
    return (
      <>
        <h1 className="type-page-title">{t("oversight.auth.invitation.expired.title")}</h1>
        <p className="text-muted">
          {t("oversight.auth.invitation.expired.body", {
            date: fmt.date(lookup.expiresAt),
            authority,
          })}
        </p>
      </>
    );
  return (
    <>
      <h1 className="type-page-title">
        {t("oversight.auth.invitation.open.title", { authority })}
      </h1>
      <p>
        {t("oversight.auth.invitation.open.body", {
          role: td(`oversight.role.${lookup.role}`, lookup.role),
          domain: lookup.emailDomain,
        })}
      </p>
      <p className="text-muted">
        {t("oversight.auth.invitation.open.ends", { date: fmt.date(lookup.expiresAt) })}
      </p>
      <p className="text-sm text-muted">{t("oversight.auth.invitation.continue.help")}</p>
      <div>
        <Button
          size="lg"
          variant="primary"
          onPress={() => window.location.assign(invitationAcceptUrl(token))}
        >
          <ArrowRightToSquare aria-hidden className="size-4 rtl:-scale-x-100" />
          {t("oversight.auth.invitation.continue")}
        </Button>
      </div>
    </>
  );
}

export function InvitationScreen() {
  const { token = "" } = useParams();
  const invitation = useInvitation(token);
  return (
    <div className="flex min-h-screen flex-col">
      <EnvironmentStrip />
      <main className="mx-auto flex w-full max-w-xl flex-1 flex-col p-6 sm:p-10">
        <div className="flex items-center justify-end gap-1">
          <ThemeToggle />
          <LanguageMenu />
        </div>
        <div
          className="flex flex-1 flex-col justify-center gap-4 py-8"
          data-invitation={invitation.data?.state ?? "loading"}
        >
          {invitation.isError ? (
            <LoadError error={invitation.error} onRetry={() => void invitation.refetch()} />
          ) : invitation.data ? (
            <Body lookup={invitation.data} token={token} />
          ) : (
            <Loading rows={3} />
          )}
        </div>
        <PoweredBy className="justify-center" />
      </main>
    </div>
  );
}
