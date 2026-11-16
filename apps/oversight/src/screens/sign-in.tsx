import {
  isApiError,
  type EmailSignInResult,
  type SignInContextFound,
} from "@academorix/oversight-api";
import {
  useAskForAccess,
  useRegisterContext,
  useSignInHelp,
  useSignInRedirect,
  useStartEmailSignIn,
  useStartSignIn,
} from "@academorix/oversight-api/react";
import { ArrowRightToSquare, CircleCheck, Key, ShieldCheck } from "@gravity-ui/icons";
import { Button, Description, FieldError, Input, Label, TextField } from "@heroui/react";
import { useMemo, useState, type ReactNode } from "react";

import { BetaStrip } from "@/components/beta-strip";
import { PersonAvatar } from "@/components/kit";
import { Notice } from "@/components/notice";
import { PoweredBy } from "@/components/powered-by";
import { ActionLink } from "@/components/pressable";
import { LanguageMenu, ThemeToggle } from "@/components/preferences";
import { useI18n } from "@/lib/i18n";
import { notify } from "@/lib/notify";
import { nextPath, signInStartUrl, type SignInHint } from "@/lib/signin-url";

/*
 * The authority's own sign-in (design canvas, board CcSignIn): two panels. The brand panel says
 * whose Oversight this is, with the authority's own map drawn from its areas; the form panel has
 * one button per sign-in method of the authority's profile, and below it the way in for a
 * reviewer invited from outside: a work address and a passkey. An address at the authority's own
 * domain is sent to the authority's account instead. Oversight has no passwords: the official
 * signs in on the authority's own page and comes back. In this beta the buttons sign the sample
 * official in, and the address decides which one (the fixture stands in for the directory).
 *
 * The page's other states are the board's: an account the directory knows that no Oversight
 * group holds ("You don't have a role here yet"), and a directory answer that arrived too late
 * ("We couldn't sign you in", with the reference to give the help desk).
 */

type Panel =
  | { kind: "start" }
  | {
      kind: "noRole";
      account: string;
      administrators: Extract<EmailSignInResult, { outcome: "no_role" }>["administrators"];
    }
  | { kind: "failed"; reference: string | null };

/**
 * The authority's areas as dots with their names: the brand panel's own picture of its country. The
 * sign-in context holds no geography (presentation-safe fields only), so the picture is drawn from
 * the public register's own facts, and not at all until they arrive.
 */
function AreaDots() {
  const { text } = useI18n();
  const areas = useRegisterContext().data?.profile.areas;
  const dots = useMemo(() => {
    if (!areas?.length) return [];
    const level = Math.max(...areas.map((a) => a.level));
    const shown = areas.filter((a) => a.level === level).slice(0, 10);
    const lngs = shown.map((a) => a.centre[0]);
    const lats = shown.map((a) => a.centre[1]);
    const [w, e] = [Math.min(...lngs), Math.max(...lngs)];
    const [south, north] = [Math.min(...lats), Math.max(...lats)];
    // A degree of longitude is shorter away from the equator: keep the picture's proportions.
    const k = Math.cos((((south + north) / 2) * Math.PI) / 180);
    const spanX = Math.max((e - w) * k, 0.01);
    const spanY = Math.max(north - south, 0.01);
    const scale = Math.min(140 / spanX, 80 / spanY);
    return shown.map((a) => ({
      id: a.id,
      name: text(a.name),
      x: 110 + (a.centre[0] - (w + e) / 2) * k * scale,
      y: 60 - (a.centre[1] - (south + north) / 2) * scale,
    }));
  }, [areas, text]);
  if (!dots.length) return null;
  return (
    <div aria-hidden className="w-full max-w-sm opacity-80" dir="ltr">
      <svg className="h-auto w-full" viewBox="0 0 220 120">
        {dots.map((d) => (
          <g key={d.id}>
            <circle cx={d.x} cy={d.y} fill="currentColor" r={2.5} />
            <text
              fill="currentColor"
              fontSize={7}
              textAnchor={d.x > 150 ? "end" : "start"}
              x={d.x + (d.x > 150 ? -5 : 5)}
              y={d.y + 2.5}
            >
              {d.name}
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
}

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
      {context.environment === "beta" ? <BetaStrip /> : null}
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

export function SignInScreen({ context }: { context: SignInContextFound }) {
  const { t, text, td } = useI18n();
  const start = useStartSignIn();
  const redirect = useSignInRedirect();
  const startEmail = useStartEmailSignIn();
  const askForAccess = useAskForAccess();
  const help = useSignInHelp();
  const { realm, methods } = context;
  const authority = { shortName: realm.shortName, name: realm.name };
  const product = t("oversight.shell.product", { authority: authority.shortName });
  const [email, setEmail] = useState("");
  const [panel, setPanel] = useState<Panel>({ kind: "start" });
  const [emailError, setEmailError] = useState<"email" | "directory" | "passkey" | null>(null);
  const [asked, setAsked] = useState(false);

  const domain = email.trim().toLowerCase().split("@")[1] ?? "";
  const ownDomain = Boolean(domain) && (help.data?.domains ?? []).includes(domain);

  const signIn = (method: string) => {
    setPanel({ kind: "start" });
    // A real server: the sign-in is the identity provider's, on the Academorix sign-in host. The page
    // only redirects there with the host, a state and the PKCE challenge (spec 7.8.2).
    if (redirect) {
      const there = redirect({
        host: window.location.host,
        returnTo: `${window.location.pathname}${window.location.search}`,
      });
      window.location.assign(there.url);
      return;
    }
    start.mutate(
      { method },
      {
        onSuccess: ({ redirectUrl }) => {
          // A real server sends the official to the authority's sign-in page.
          if (redirectUrl) window.location.assign(redirectUrl);
        },
        onError: () => setPanel({ kind: "failed", reference: null }),
      },
    );
  };

  const withAddress = (method: "directory" | "passkey") => {
    setEmailError(null);
    startEmail.mutate(
      { email, method },
      {
        onSuccess: (result) => {
          if (result.outcome === "no_role") {
            setAsked(false);
            setPanel({
              kind: "noRole",
              account: result.account,
              administrators: result.administrators,
            });
          } else if (result.outcome === "expired")
            setPanel({ kind: "failed", reference: result.reference });
        },
        onError: (error) => {
          if (isApiError(error, "invalid_argument"))
            setEmailError(error.reason === "not_directory" ? "directory" : "email");
          else if (isApiError(error, "not_found")) setEmailError("passkey");
          else setPanel({ kind: "failed", reference: null });
        },
      },
    );
  };

  return (
    <SignInFrame aside={<AreaDots />} context={context}>
      {panel.kind === "noRole" ? (
        <div className="space-y-5">
          <div className="space-y-2">
            <h1 className="type-page-title">{t("oversight.signIn.noRole.title")}</h1>
            <p className="text-muted">
              {t("oversight.signIn.noRole.body", {
                authority: authority.shortName,
                account: panel.account,
              })}
            </p>
          </div>
          <section aria-labelledby="sign-in-admins" className="space-y-2">
            <h2 className="text-sm font-semibold" id="sign-in-admins">
              {t("oversight.signIn.noRole.ask")}
            </h2>
            <ul className="space-y-2">
              {panel.administrators.map((a) => (
                <li key={a.id} className="flex items-center gap-2.5">
                  <PersonAvatar person={a} size="sm" />
                  <p className="min-w-0 text-sm leading-tight">
                    <span className="block font-medium">{text(a.name)}</span>
                    <span className="block text-muted">
                      {td(`oversight.role.${a.role}`, a.role)}
                    </span>
                  </p>
                </li>
              ))}
            </ul>
          </section>
          {asked ? (
            <Notice kind="success" title={t("oversight.signIn.noRole.asked")} />
          ) : (
            <Button
              fullWidth
              isPending={askForAccess.isPending}
              size="lg"
              variant="primary"
              onPress={() =>
                askForAccess.mutate(
                  { email: panel.account },
                  {
                    onSuccess: () => setAsked(true),
                    onError: () => notify.error(t("oversight.signIn.failed.body")),
                  },
                )
              }
            >
              <CircleCheck aria-hidden className="size-4" />
              {t("oversight.signIn.noRole.request")}
            </Button>
          )}
          <p className="text-sm text-muted">{t("oversight.signIn.noRole.what")}</p>
          <Button
            fullWidth
            size="lg"
            variant="tertiary"
            onPress={() => {
              setPanel({ kind: "start" });
              setEmail("");
            }}
          >
            {t("oversight.signIn.noRole.other")}
          </Button>
        </div>
      ) : panel.kind === "failed" ? (
        <div className="space-y-5">
          <div className="space-y-2">
            <h1 className="type-page-title">{t("oversight.signIn.failed.title")}</h1>
            <p className="text-muted">
              {panel.reference
                ? t("oversight.signIn.failed.expired", { authority: authority.shortName })
                : t("oversight.signIn.failed.body")}
            </p>
            {panel.reference ? (
              <p className="text-sm text-muted">{t("oversight.signIn.failed.why")}</p>
            ) : null}
          </div>
          {panel.reference ? (
            <div className="space-y-1 rounded-surface bg-surface-secondary p-3">
              <p className="text-xs text-muted">{t("oversight.signIn.failed.reference")}</p>
              <p className="font-mono text-sm" dir="ltr">
                {panel.reference}
              </p>
              <p className="pt-1 text-xs text-muted">
                {t("oversight.signIn.failed.helpdesk", { authority: authority.shortName })}
              </p>
            </div>
          ) : null}
          <Button fullWidth size="lg" variant="primary" onPress={() => setPanel({ kind: "start" })}>
            {t("oversight.signIn.failed.retry")}
          </Button>
        </div>
      ) : (
        <>
          <div className="space-y-2">
            <h1 className="type-page-title">{t("oversight.signIn.title", { product })}</h1>
            <p className="text-muted">
              {t("oversight.signIn.who", { authority: authority.shortName })}
            </p>
          </div>

          <div className={ownDomain ? "hidden" : "space-y-3"}>
            {methods.sso.map((method, i) => (
              <Button
                key={method.key}
                fullWidth
                isPending={start.isPending}
                size="lg"
                variant={i === 0 ? "primary" : "secondary"}
                onPress={() => signIn(method.key)}
              >
                <ArrowRightToSquare aria-hidden className="size-4 rtl:-scale-x-100" />
                {t("oversight.signIn.continueWith", { method: text(method.label) })}
              </Button>
            ))}
            <p className="text-sm text-muted">
              {t("oversight.signIn.how", { authority: authority.shortName })}
            </p>
          </div>

          <section aria-labelledby="sign-in-outside" className="space-y-3">
            <h2 className="text-sm font-semibold" id="sign-in-outside">
              {ownDomain
                ? t("oversight.signIn.own.title", { authority: authority.shortName })
                : t("oversight.signIn.outside.title", { authority: authority.shortName })}
            </h2>
            <TextField
              className="w-full"
              isInvalid={emailError !== null}
              type="email"
              value={email}
              onChange={(v) => {
                setEmail(v);
                setEmailError(null);
              }}
            >
              <Label>{t("oversight.signIn.email.label")}</Label>
              <Input
                className="text-base sm:text-sm"
                dir="ltr"
                placeholder={t("oversight.signIn.email.placeholder")}
              />
              {ownDomain ? (
                <Description>
                  {t("oversight.signIn.own.body", {
                    domain,
                    authority: authority.shortName,
                  })}
                </Description>
              ) : null}
              <FieldError>
                {emailError
                  ? t(`oversight.signIn.error.${emailError}`, {
                      authority: authority.shortName,
                    })
                  : ""}
              </FieldError>
            </TextField>
            {ownDomain ? (
              <div className="space-y-2">
                <Button
                  fullWidth
                  isPending={startEmail.isPending}
                  size="lg"
                  variant="primary"
                  onPress={() => withAddress("directory")}
                >
                  <ArrowRightToSquare aria-hidden className="size-4 rtl:-scale-x-100" />
                  {t("oversight.signIn.continueWith", {
                    method: methods.sso[0] ? text(methods.sso[0].label) : "",
                  })}
                </Button>
                <Button fullWidth size="lg" variant="tertiary" onPress={() => setEmail("")}>
                  {t("oversight.signIn.own.other")}
                </Button>
                <p className="text-xs text-muted">
                  {t("oversight.signIn.own.admin", { authority: authority.shortName })}
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                <Button
                  fullWidth
                  isDisabled={email.trim() === ""}
                  isPending={startEmail.isPending}
                  size="lg"
                  variant="secondary"
                  onPress={() => withAddress("passkey")}
                >
                  <Key aria-hidden className="size-4" />
                  {t("oversight.signIn.passkey")}
                </Button>
                <p className="text-sm text-muted">
                  {t("oversight.signIn.passkey.help", { authority: authority.shortName })}
                </p>
              </div>
            )}
            {help.data ? (
              <ActionLink href="/portal">
                {t("oversight.signIn.owners", { scheme: text(help.data.ownerIdScheme) })}
              </ActionLink>
            ) : null}
          </section>

          <p className="flex items-start gap-2 text-sm text-muted">
            <ShieldCheck aria-hidden className="mt-1 size-4 shrink-0" />
            {t("oversight.signIn.recorded")}
          </p>
          <Notice kind="info" title={t("oversight.signIn.betaNote")} />
        </>
      )}
    </SignInFrame>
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
