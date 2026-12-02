import type { InvitationLookup } from "@academorix/oversight-api";
import { useInvitation } from "@academorix/oversight-api/react";
import { ArrowRightToSquare } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useEffect, useState } from "react";
import { useLocation, useParams } from "react-router";

import { EnvironmentStrip } from "@/components/environment-strip/environment-strip";
import { Loading, LoadError } from "@/components/kit/kit";
import { PoweredBy } from "@/components/powered-by/powered-by";
import { LanguageMenu, ThemeToggle } from "@/components/preferences/preferences";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import {
  invitationAcceptForm,
  invitationTokenOf,
  signInStartUrl,
} from "@/functions/signin-url.function";

/*
 * `/invitation#token=…` (spec 7.8.3; ACA-2952 u5: the token in the FRAGMENT, read here, taken out of the
 * address at once, looked up with a POST body and handed on in a form POST, so it never rides a URL;
 * an older `/invitation/<token>` is redirected once by the Worker). What an invitation link says,
 * before anything is accepted. Public, and it names nobody: the authority, the role and the domain of
 * the invited address. Open: Continue posts to the Academorix sign-in host through the Worker
 * (`POST /auth/invitation`), where the invited person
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
        <Button size="lg" variant="primary" onPress={() => postInvitationAccept(token)}>
          <ArrowRightToSquare aria-hidden className="size-4 rtl:-scale-x-100" />
          {t("oversight.auth.invitation.continue")}
        </Button>
      </div>
    </>
  );
}

/** The hand-off to the sign-in host: a form POST, the token in the body (never a URL). */
function postInvitationAccept(token: string): void {
  const { action, fields } = invitationAcceptForm(token);
  const form = document.createElement("form");
  form.method = "POST";
  form.action = action;
  for (const [name, value] of fields) {
    const input = document.createElement("input");
    input.type = "hidden";
    input.name = name;
    input.value = value;
    form.append(input);
  }
  document.body.append(form);
  form.submit();
}

/**
 * The invitation's token: the fragment's, read once and kept in the page while the address is cleaned
 * at once (so it stays out of the history entry, a screenshot of the address bar and a copied link); a
 * path token reached inside the app (the Worker redirects the address itself) is moved the same way.
 */
function useInvitationToken(): string {
  const { hash } = useLocation();
  const { token: inPath } = useParams();
  const [token, setToken] = useState<string>(() => invitationTokenOf(hash) ?? inPath ?? "");
  const fresh = invitationTokenOf(hash);
  if (fresh !== null && fresh !== token) setToken(fresh);
  useEffect(() => {
    if (hash || inPath)
      window.history.replaceState(window.history.state, "", `/invitation${window.location.search}`);
  }, [hash, inPath]);
  return token;
}

/**
 * ACA-2998 F24: a link with no token (or one that is not of a token's shape) has nothing to look up, so
 * the lookup never runs and its answer never comes. That is the "unknown" state, shown at once, never
 * the loading rows for good.
 */
const NO_TOKEN: InvitationLookup = { state: "unknown" };

export function InvitationScreen() {
  const token = useInvitationToken();
  const invitation = useInvitation(token || undefined);
  const lookup = token ? invitation.data : NO_TOKEN;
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
          data-invitation={lookup?.state ?? "loading"}
        >
          {token && invitation.isError ? (
            <LoadError error={invitation.error} onRetry={() => void invitation.refetch()} />
          ) : lookup ? (
            <Body lookup={lookup} token={token} />
          ) : (
            <Loading rows={3} />
          )}
        </div>
        <PoweredBy className="justify-center" />
      </main>
    </div>
  );
}
