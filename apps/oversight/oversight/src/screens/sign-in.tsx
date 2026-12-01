import { type SignInContextFound } from "@academorix/oversight-api";
import { ArrowRightToSquare, Key, ShieldCheck } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useState, type ReactNode } from "react";

import { EnvironmentStrip } from "@/components/environment-strip/environment-strip";
import { Notice } from "@/components/notice/notice";
import { PoweredBy } from "@/components/powered-by/powered-by";
import { ActionLink } from "@/components/pressable/pressable";
import { LanguageMenu, ThemeToggle } from "@/components/preferences/preferences";
import { useI18n } from "@/components/i18n/i18n";
import { nextPath, signInStartUrl, type SignInHint } from "@/functions/signin-url.function";

/*
 * The authority's own sign-in (design canvas, board CcSignIn): two panels. The brand panel says whose Oversight
 * this is; the form panel has one button per sign-in method of the authority's profile, then a passkey. Oversight
 * has no passwords: the official signs in on the authority's own page and comes back (`AuthoritySignInScreen`).
 * The demo's own sign-in, which signs the sample official in, is `demo-sign-in.tsx`.
 */

/**
 * The sign-in's two panels (design canvas, board CcSignIn): the brand panel says whose Oversight this is
 * (the authority's name, initials, pitch and host), the form panel takes what the page draws in it.
 */
export function SignInFrame({
  context,
  aside,
  children,
}: {
  context: SignInContextFound;
  /** A picture under the brand panel's head (the demo's map of areas). */
  aside?: ReactNode;
  children: ReactNode;
}) {
  const { t, text } = useI18n();
  const { realm } = context;
  const authority = { shortName: realm.shortName, name: realm.name };
  const product = t("oversight.shell.product", { authority: authority.shortName });
  const header = (
    <div className="flex items-center gap-3">
      <span
        aria-hidden
        className="inline-grid size-12 shrink-0 place-items-center rounded-control bg-accent-foreground text-base font-semibold tracking-wide text-accent"
      >
        {realm.shortName.slice(0, 2).toUpperCase()}
      </span>
      <div className="min-w-0 leading-tight">
        <p className="font-semibold">{authority.shortName}</p>
        <p className="text-sm opacity-90">{text(authority.name)}</p>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen flex-col">
      <EnvironmentStrip environment={context.environment} />
      <div className="grid flex-1 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
        <aside className="flex flex-col justify-between gap-10 bg-accent p-8 text-accent-foreground sm:p-12">
          {header}
          <div className="space-y-6">
            {aside}
            <div className="max-w-md space-y-4">
              <p className="type-page-title text-4xl">{product}</p>
              <p className="text-lg opacity-90">
                {t("oversight.signIn.pitch", { authority: authority.shortName })}
              </p>
            </div>
          </div>
          <p className="text-sm opacity-90" dir="ltr">
            {context.host}
          </p>
        </aside>

        <main className="flex flex-col p-6 sm:p-10">
          <div className="flex items-center justify-end gap-1">
            <ThemeToggle />
            <LanguageMenu />
          </div>
          <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-6 py-8">
            {children}
          </div>
          <PoweredBy className="justify-center" />
        </main>
      </div>
    </div>
  );
}

/*
 * Signing in to an authority's host on a real server (spec 7.8.2): no password, no field. The page
 * names the authority from the host's sign-in context (name, brand, the methods it allows) and sends the
 * browser to the Worker's `/auth/start`, which does the PKCE round trip through the Academorix sign-in
 * host and comes back with the host's own session. Single sign-on buttons (the authority's connected
 * provider, required where one is connected) and a passkey. A session that ended shows its reason above,
 * in place, on the page the person was on.
 */
export function AuthoritySignInScreen({
  context,
  ended = null,
}: {
  context: SignInContextFound;
  ended?: "expired" | "idle" | "revoked" | "gone" | null;
}) {
  const { t, text } = useI18n();
  const [going, setGoing] = useState<string | null>(null);
  const { realm, methods, legal } = context;
  const authority = realm.shortName;
  const product = t("oversight.shell.product", { authority });
  const sso = methods.allowed.includes("sso") ? methods.sso : [];
  const passkey = methods.allowed.includes("passkey") && methods.required?.includes("sso") !== true;
  const next = nextPath(window.location.pathname, window.location.search);

  const go = (id: string, hint: SignInHint) => {
    setGoing(id);
    window.location.assign(signInStartUrl(next, hint));
  };

  return (
    <SignInFrame context={context}>
      {ended ? (
        <Notice kind="warning" role="status" title={t("oversight.auth.ended.title")}>
          <span data-testid="signin-ended" data-ended={ended}>
            {t(`oversight.auth.ended.${ended}`, { authority })}
          </span>
        </Notice>
      ) : null}
      <div className="space-y-2">
        <h1 className="type-page-title">{t("oversight.signIn.title", { product })}</h1>
        <p className="text-muted">{t("oversight.auth.signIn.noPasswords", { authority })}</p>
      </div>
      <div className="space-y-3">
        {sso.map((method, i) => (
          <Button
            key={method.key}
            fullWidth
            data-testid={`signin-sso-${method.key}`}
            isPending={going === method.key}
            size="lg"
            variant={i === 0 ? "primary" : "secondary"}
            onPress={() => go(method.key, { method: "sso", provider: method.key })}
          >
            <ArrowRightToSquare aria-hidden className="size-4 rtl:-scale-x-100" />
            {t("oversight.signIn.continueWith", { method: text(method.label) })}
          </Button>
        ))}
        {methods.required?.includes("sso") ? (
          <p className="text-sm text-muted">{t("oversight.auth.signIn.required", { authority })}</p>
        ) : null}
        {passkey ? (
          <Button
            fullWidth
            data-testid="signin-passkey"
            isPending={going === "passkey"}
            size="lg"
            variant={sso.length ? "secondary" : "primary"}
            onPress={() => go("passkey", { method: "passkey" })}
          >
            <Key aria-hidden className="size-4" />
            {t("oversight.signIn.passkey")}
          </Button>
        ) : null}
      </div>
      <p className="text-sm text-muted">{t("oversight.auth.signIn.invited")}</p>
      {legal.length ? (
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          {legal.map((l) => (
            <li key={l.key}>
              <ActionLink newTab href={l.url}>
                {l.key === "privacy" || l.key === "terms"
                  ? t(`oversight.auth.legal.${l.key}`)
                  : text(l.label)}
              </ActionLink>
            </li>
          ))}
        </ul>
      ) : null}
      <p className="flex items-start gap-2 text-sm text-muted">
        <ShieldCheck aria-hidden className="mt-1 size-4 shrink-0" />
        {t("oversight.signIn.recorded")}
      </p>
    </SignInFrame>
  );
}
